#!/usr/bin/env python3
"""
migration_service.py - Service layer with disk persistence and progress tracking.

Flow:
1. POST /upload -> save data, launch background processing thread
2. GET /progress -> return current processing state (poll every 5s)
3. GET /all -> return results from disk if available
4. New upload -> invalidate everything and recalculate
"""

import sys
import os
import time
import json
import hashlib
import threading
from datetime import datetime
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'algorithms'))
from common import (
    count_violators, evaluate_state,
    identify_components_in_paths, compute_path_latency
)
from algo_greedy import run_greedy
from algo_impact import run_impact
from algo_beam_search import run_beam_search

BASE_DIR = os.path.dirname(os.path.dirname(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, 'uploaded_data')
RESULTS_DIR = os.path.join(BASE_DIR, 'results')
HISTORY_DIR = os.path.join(BASE_DIR, 'csv_history')

os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(RESULTS_DIR, exist_ok=True)
os.makedirs(HISTORY_DIR, exist_ok=True)

# In-memory cache
_data = None
_results = None

# Processing progress
_progress = {
    'status': 'idle',   # idle | processing | done | error
    'step': '',
    'percent': 0,
    'error': None,
}
_processing_lock = threading.Lock()


def _file(name):
    return os.path.join(UPLOAD_DIR, name)


def _result(name):
    return os.path.join(RESULTS_DIR, name)


def _set_progress(status, step='', percent=0, error=None):
    global _progress
    _progress = {'status': status, 'step': step, 'percent': percent, 'error': error}


def get_progress():
    return dict(_progress)


def has_data():
    return (os.path.exists(_result('baseline.json'))
            and os.path.exists(_result('algorithms.json')))


def _build_data_from_uploaded():
    with open(_file('nodes.json')) as f:
        nodes = json.load(f)
    with open(_file('edges.json')) as f:
        edges = json.load(f)
    with open(_file('paths.json')) as f:
        paths_raw = json.load(f)

    node_to_comp = {}
    comp_to_arch = {}
    for n in nodes:
        node_to_comp[int(n['node'])] = str(n['component'])
        comp_to_arch[str(n['component'])] = str(n['architecture'])

    latencies = {}
    for e in edges:
        if e['avg_time'] is not None:
            latencies[(int(e['invoker']), int(e['invoked']))] = float(e['avg_time'])

    path_groups = defaultdict(list)
    for row in paths_raw:
        pid = row['path_id']
        inv = row['invoker']
        ivd = row['invoked']
        if inv is None or ivd is None:
            continue
        path_groups[pid].append((int(inv), int(ivd)))

    parsed_paths = []
    for pid in sorted(path_groups.keys(), key=lambda x: int(x)):
        edges_list = path_groups[pid]
        seen = set()
        unique = []
        for e in edges_list:
            if e[0] == -1 or e[1] == -1:
                continue
            if e not in seen:
                seen.add(e)
                unique.append(e)
        parsed_paths.append({'id': int(pid), 'edges': unique})

    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']

    return {
        'latencies': latencies,
        'parsed_paths': parsed_paths,
        'node_to_comp': node_to_comp,
        'comp_to_arch': comp_to_arch,
        'components_in_paths': components_in_paths,
        'onprem_components': onprem_components,
    }


def get_data():
    global _data
    if _data is not None:
        return _data
    if not os.path.exists(_file('nodes.json')):
        return None
    _data = _build_data_from_uploaded()
    return _data


def _process_in_background(nodes, edges, paths, settings):
    """Run all processing in a separate thread with progress updates."""
    global _data, _results

    try:
        # Step 1: Save data to disk
        _set_progress('processing', 'Saving data to disk...', 5)
        with open(_file('nodes.json'), 'w') as f:
            json.dump(nodes, f)
        with open(_file('edges.json'), 'w') as f:
            json.dump(edges, f)
        with open(_file('paths.json'), 'w') as f:
            json.dump(paths, f)
        with open(_file('settings.json'), 'w') as f:
            json.dump(settings, f)

        # Save history snapshot
        _save_history_snapshot(nodes, edges, paths, settings)

        # Invalidate cache
        _data = None
        _results = None

        # Step 2: Build data structures
        _set_progress('processing', 'Processing data...', 10)
        d = _build_data_from_uploaded()
        _data = d
        n_paths = len(d['parsed_paths'])

        # Step 3: Baseline
        _set_progress('processing', 'Computing baseline...', 15)
        state = evaluate_state(
            d['parsed_paths'], d['latencies'],
            d['node_to_comp'], d['comp_to_arch']
        )
        n_violating = sum(1 for p in state if not p['cumple'])
        baseline = {
            'total_paths': len(state),
            'cumplen': len(state) - n_violating,
            'violan': n_violating,
            'pct_cumplen': round((len(state) - n_violating) / len(state) * 100, 1) if state else 0,
            'componentes_onprem': len(d['onprem_components']),
            'componentes_cloud': len(d['components_in_paths']) - len(d['onprem_components']),
        }

        # Step 4: Algorithms (~25% progress each)
        algo_list = [
            ('greedy', 'Running Greedy...', 20, run_greedy, {}),
            ('impact', 'Running Impact-based...', 45, run_impact, {}),
            ('beam_search', 'Running Beam Search...', 70, run_beam_search, {'beam_width': 2}),
        ]

        algorithms = {}
        for name, label, pct, func, kwargs in algo_list:
            _set_progress('processing', label, pct)
            t0 = time.time()
            plan, _ = func(
                d['parsed_paths'], d['latencies'],
                d['node_to_comp'], d['comp_to_arch'],
                d['onprem_components'], **kwargs
            )
            elapsed = round(time.time() - t0, 1)

            steps = []
            for p in plan:
                steps.append({
                    'paso': int(p['paso']),
                    'componentes': list(p['componentes']),
                    'fuera_sla': int(p['violadores_despues']),
                    'latencia_max': round(float(p.get('latencia_max', 0)), 2),
                    'pct_cumplen': round(
                        float((n_paths - p['violadores_despues']) / n_paths * 100), 1
                    ) if n_paths else 0,
                })

            v_final = plan[-1]['violadores_despues'] if plan else 0
            max_v = max(p['violadores_despues'] for p in plan) if plan else 0
            peak_lat = max(p.get('latencia_max', 0) for p in plan) if plan else 0

            algorithms[name] = {
                'plan': steps,
                'n_pasos': len(steps),
                'violadores_final': int(v_final),
                'max_violadores_durante': int(max_v),
                'pico_latencia_max': round(float(peak_lat), 2),
                'tiempo_calculo_s': elapsed,
            }

        # Step 5: Evaluate paths and components
        _set_progress('processing', 'Evaluating paths...', 90)
        paths_evaluated = evaluate_state(
            d['parsed_paths'], d['latencies'],
            d['node_to_comp'], d['comp_to_arch']
        )

        components = []
        for comp, arch in d['comp_to_arch'].items():
            components.append({
                'component': comp,
                'architecture': arch,
                'in_critical_paths': comp in d['components_in_paths'],
            })

        # Step 6: Save results to disk
        _set_progress('processing', 'Saving results...', 95)
        results = {
            'baseline': baseline,
            'algorithms': algorithms,
            'paths': paths_evaluated,
            'components': components,
            'settings': settings,
        }
        with open(_result('baseline.json'), 'w') as f:
            json.dump(baseline, f)
        with open(_result('algorithms.json'), 'w') as f:
            json.dump(algorithms, f)
        with open(_result('paths.json'), 'w') as f:
            json.dump(paths_evaluated, f)
        with open(_result('components.json'), 'w') as f:
            json.dump(components, f)

        _results = results
        _set_progress('done', 'Completed', 100)

    except Exception as e:
        _set_progress('error', str(e), 0, error=str(e))


def start_upload_and_process(nodes, edges, paths, settings):
    """Launch background processing. Returns immediately."""
    if _progress['status'] == 'processing':
        return False
    _set_progress('processing', 'Starting...', 0)
    t = threading.Thread(
        target=_process_in_background,
        args=(nodes, edges, paths, settings),
        daemon=True,
    )
    t.start()
    return True


def get_stored_results():
    global _results
    if _results is not None:
        return _results
    if not has_data():
        return None
    try:
        with open(_result('baseline.json')) as f:
            baseline = json.load(f)
        with open(_result('algorithms.json')) as f:
            algorithms = json.load(f)
        with open(_result('paths.json')) as f:
            paths = json.load(f)
        with open(_result('components.json')) as f:
            components = json.load(f)
        settings = None
        if os.path.exists(_file('settings.json')):
            with open(_file('settings.json')) as f:
                settings = json.load(f)
        _results = {
            'baseline': baseline,
            'algorithms': algorithms,
            'paths': paths,
            'components': components,
            'settings': settings,
        }
        return _results
    except Exception as e:
        print(f"Error reading results from disk: {e}")
        return None


def get_baseline():
    r = get_stored_results()
    return r['baseline'] if r else None


def get_all_paths(threshold=150.0):
    r = get_stored_results()
    return r['paths'] if r else []


def get_violators(threshold=150.0):
    paths = get_all_paths(threshold)
    return [p for p in paths if not p['cumple']]


def get_components():
    r = get_stored_results()
    return r['components'] if r else []


def get_algorithms():
    r = get_stored_results()
    return r['algorithms'] if r else None


def evaluate_with_migrated(migrated_components, threshold=150.0):
    d = get_data()
    if not d:
        return None
    comp_arch = dict(d['comp_to_arch'])
    for c in migrated_components:
        comp_arch[c] = 'cloud'
    state = evaluate_state(
        d['parsed_paths'], d['latencies'],
        d['node_to_comp'], comp_arch, threshold
    )
    n_violating = sum(1 for p in state if not p['cumple'])
    return {
        'paths': state,
        'violan': n_violating,
        'cumplen': len(state) - n_violating,
        'total': len(state),
        'pct_cumplen': round((len(state) - n_violating) / len(state) * 100, 1),
    }


def get_path_latency(path_id, migrated_components=None):
    d = get_data()
    if not d:
        return None
    comp_arch = dict(d['comp_to_arch'])
    if migrated_components:
        for c in migrated_components:
            comp_arch[c] = 'cloud'
    for p in d['parsed_paths']:
        if p['id'] == path_id:
            lat = compute_path_latency(
                p['edges'], d['latencies'], d['node_to_comp'], comp_arch
            )
            seen = []
            seen_set = set()
            for a, b in p['edges']:
                if a not in seen_set:
                    seen.append(a)
                    seen_set.add(a)
                if b not in seen_set:
                    seen.append(b)
                    seen_set.add(b)
            nodes_info = []
            for node in seen:
                comp = d['node_to_comp'].get(node)
                arch = comp_arch.get(comp, 'on-prem') if comp else 'on-prem'
                nodes_info.append({
                    'node': node,
                    'component': comp,
                    'architecture': arch,
                })
            return {
                'path_id': path_id,
                'latencia': round(float(lat), 2),
                'cumple': bool(lat <= 150.0),
                'nodes': nodes_info,
            }
    return None


def get_graph_data(migrated_components=None):
    d = get_data()
    if not d:
        return {'nodes': [], 'links': []}
    comp_arch = dict(d['comp_to_arch'])
    if migrated_components:
        for c in migrated_components:
            comp_arch[c] = 'cloud'

    comp_set = set()
    link_counts = {}

    for p in d['parsed_paths']:
        for a, b in p['edges']:
            ca = d['node_to_comp'].get(a, None)
            cb = d['node_to_comp'].get(b, None)
            if not ca or not cb:
                continue
            comp_set.add(ca)
            comp_set.add(cb)
            if ca != cb:
                key = tuple(sorted([ca, cb]))
                link_counts[key] = link_counts.get(key, 0) + 1

    path_comp_set = set(comp_set)

    for (a, b) in d['latencies']:
        ca = d['node_to_comp'].get(a, None)
        cb = d['node_to_comp'].get(b, None)
        if not ca or not cb:
            continue
        comp_set.add(ca)
        comp_set.add(cb)
        if ca != cb:
            key = tuple(sorted([ca, cb]))
            if key not in link_counts:
                link_counts[key] = 1

    nodes = [{'id': c, 'arch': comp_arch.get(c, 'on-prem'), 'in_paths': c in path_comp_set}
             for c in comp_set]
    links = [{'source': ca, 'target': cb, 'count': cnt,
              'hasPenalty': comp_arch.get(ca, 'on-prem') != comp_arch.get(cb, 'on-prem')}
             for (ca, cb), cnt in link_counts.items()]

    return {'nodes': nodes, 'links': links}


# ============================================================
# CSV UPLOAD HISTORY
# ============================================================

def _history_index_path():
    return os.path.join(HISTORY_DIR, 'index.json')


def _load_history_index():
    path = _history_index_path()
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    return []


def _save_history_index(index):
    with open(_history_index_path(), 'w') as f:
        json.dump(index, f, indent=2)


def _compute_data_hash(nodes, edges, paths, settings):
    """Generate a SHA-256 hash from the data to detect duplicates."""
    h = hashlib.sha256()
    h.update(json.dumps(nodes, sort_keys=True, default=str).encode())
    h.update(json.dumps(edges, sort_keys=True, default=str).encode())
    h.update(json.dumps(paths, sort_keys=True, default=str).encode())
    h.update(json.dumps(settings, sort_keys=True, default=str).encode())
    return h.hexdigest()[:16]


def _save_history_snapshot(nodes, edges, paths, settings):
    """Save a copy of uploaded data with timestamp. Avoids duplicates by hash."""
    data_hash = _compute_data_hash(nodes, edges, paths, settings)
    index = _load_history_index()
    for entry in index:
        if entry.get('data_hash') == data_hash:
            return

    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    snapshot_dir = os.path.join(HISTORY_DIR, ts)
    os.makedirs(snapshot_dir, exist_ok=True)

    with open(os.path.join(snapshot_dir, 'nodes.json'), 'w') as f:
        json.dump(nodes, f)
    with open(os.path.join(snapshot_dir, 'edges.json'), 'w') as f:
        json.dump(edges, f)
    with open(os.path.join(snapshot_dir, 'paths.json'), 'w') as f:
        json.dump(paths, f)
    with open(os.path.join(snapshot_dir, 'settings.json'), 'w') as f:
        json.dump(settings, f)

    index.append({
        'id': ts,
        'date': datetime.now().isoformat(),
        'data_hash': data_hash,
        'n_nodes': len(nodes),
        'n_edges': len(edges),
        'n_paths': len(paths),
        'settings': settings,
    })
    _save_history_index(index)


def list_history():
    """Return list of saved snapshots, most recent first."""
    index = _load_history_index()
    return list(reversed(index))


def get_history_snapshot(snapshot_id):
    """Return data from a specific snapshot."""
    snapshot_dir = os.path.join(HISTORY_DIR, snapshot_id)
    if not os.path.isdir(snapshot_dir):
        return None
    result = {}
    for name in ('nodes', 'edges', 'paths', 'settings'):
        fpath = os.path.join(snapshot_dir, f'{name}.json')
        if os.path.exists(fpath):
            with open(fpath) as f:
                result[name] = json.load(f)
    return result


def restore_history_snapshot(snapshot_id):
    """Restore a snapshot: copy data and relaunch processing."""
    data = get_history_snapshot(snapshot_id)
    if not data:
        return False
    return start_upload_and_process(
        data.get('nodes', []),
        data.get('edges', []),
        data.get('paths', []),
        data.get('settings', {}),
    )


def delete_history_snapshot(snapshot_id):
    """Delete a snapshot from history."""
    import shutil
    snapshot_dir = os.path.join(HISTORY_DIR, snapshot_id)
    if os.path.isdir(snapshot_dir):
        shutil.rmtree(snapshot_dir)
    index = _load_history_index()
    index = [e for e in index if e['id'] != snapshot_id]
    _save_history_index(index)
    return True
