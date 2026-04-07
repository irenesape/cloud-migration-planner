#!/usr/bin/env python3
"""
common.py - Module shared by all migration algorithms.

Contains:
- Data loading (edges, paths, nodes)
- Latency calculation by critical path (DAG) with +30ms penalty
- Migration state evaluation (count violators)
- Results saving

All functions are documented so any team member can understand them without prior context.
"""

import pandas as pd
import ast
import numpy as np
from collections import defaultdict
import json
import os


# ============================================================
# DATA LOADING
# ============================================================

def load_data():
    """
    Load the 3 data files and prepare the necessary structures.

    Returns:
        latencies: dict (invoker, invoked) -> avg_time in ms
        parsed_paths: list of dicts {'id': int, 'edges': [(a,b), ...]}
                      with unique edges and without nodes -1
        node_to_comp: dict node -> component (e.g.: 15075 -> 'C002310')
        comp_to_arch: dict component -> 'on-prem' or 'cloud'
    """
    # Relative path from project root
    base = os.path.join(os.path.dirname(__file__), '..')

    # --- Edges with latency ---
    df_edges = pd.read_csv(os.path.join(base, 'data', 'edges_with_time.csv'))
    latencies = {}
    for _, row in df_edges.iterrows():
        key = (int(row['invoker']), int(row['invoked']))
        if pd.notna(row['avg_time']):
            latencies[key] = float(row['avg_time'])

    # --- Paths (critical paths of the system) ---
    df_paths = pd.read_csv(os.path.join(base, 'data', 'paths.csv'))

    # --- Nodes (node -> component + architecture) ---
    df_nodes = pd.read_csv(os.path.join(base, 'data', 'nodes.csv'))
    node_to_comp = {int(k): str(v) for k, v in zip(df_nodes['node'], df_nodes['component'])}

    # Architecture by component
    # (all nodes of the same component have the same architecture)
    comp_to_arch = {}
    for _, row in df_nodes.iterrows():
        comp_to_arch[str(row['component'])] = str(row['architecture'])

    # --- Parse paths ---
    # Each path is a list of tuples (invoker, invoked) ordered in time.
    # We filter out nodes -1 (NA) and remove duplicate edges while maintaining order.
    parsed_paths = []
    for idx, row in df_paths.iterrows():
        try:
            edges = ast.literal_eval(row['full_path'])
            # Remove edges with node -1
            edges_clean = [(a, b) for a, b in edges if a != -1 and b != -1]
            # Unique edges maintaining chronological order
            seen = set()
            unique = []
            for e in edges_clean:
                if e not in seen:
                    seen.add(e)
                    unique.append(e)
            parsed_paths.append({'id': idx, 'edges': unique})
        except Exception:
            continue

    print(f"Data loaded:")
    print(f"  Edges with latency: {len(latencies)}")
    print(f"  Paths: {len(parsed_paths)}")
    print(f"  Components: {len(comp_to_arch)} "
          f"({sum(1 for v in comp_to_arch.values() if v=='on-prem')} on-prem, "
          f"{sum(1 for v in comp_to_arch.values() if v=='cloud')} cloud)")

    return latencies, parsed_paths, node_to_comp, comp_to_arch


# ============================================================
# LATENCY CALCULATION (Critical Path Method)
# ============================================================

def get_edge_latency(edge, latencies):
    """Gets the base latency of an edge."""
    a, b = edge
    if a == b or a == -1 or b == -1:
        return 0.0
    return latencies.get(edge, 0.0)


def compute_path_latency(edges, latencies, node_to_comp, comp_arch):
    """Calculates the latency of a critical path using the critical path method (DAG)."""
    if not edges:
        return 0.0

    n = len(edges)

    # Step 1: Calculate latency of each edge (base + penalty)
    lats = []
    for a, b in edges:
        base = get_edge_latency((a, b), latencies)
        comp_a = node_to_comp.get(a, '?')
        comp_b = node_to_comp.get(b, '?')
        if comp_a != comp_b:
            arch_a = comp_arch.get(comp_a, 'on-prem')
            arch_b = comp_arch.get(comp_b, 'on-prem')
            if arch_a != arch_b:
                base += 30.0
        lats.append(base)

    # Step 2: DP for the critical path
    dp = [0.0] * n
    for i in range(n):
        invoker_i = edges[i][0]
        max_dep = 0.0
        for j in range(i):
            if edges[j][1] == invoker_i and dp[j] > max_dep:
                max_dep = dp[j]
        dp[i] = max_dep + lats[i]

    return max(dp)

# ============================================================
# OPTIMIZED: Precomputed path structures for fast evaluation
# ============================================================

def precompute_paths(parsed_paths, latencies, node_to_comp):
    """
    Precompute static data for each path to avoid redundant work in hot loops.

    For each path, precomputes:
    - base_lats: base latency per edge (without penalty)
    - comp_pairs: (comp_a, comp_b) per edge for penalty check
    - deps: for each edge i, list of edge indices j that it depends on
    - has_cross: whether the edge crosses different components (penalty candidate)

    Returns:
        list of precomputed path dicts
    """
    precomputed = []
    for p in parsed_paths:
        edges = p['edges']
        n = len(edges)
        if n == 0:
            precomputed.append({'id': p['id'], 'n': 0})
            continue

        base_lats = []
        comp_pairs = []
        for a, b in edges:
            base_lats.append(get_edge_latency((a, b), latencies))
            ca = node_to_comp.get(a, '?')
            cb = node_to_comp.get(b, '?')
            comp_pairs.append((ca, cb))

        # Precompute dependency indices: deps[i] = list of j where edges[j][1] == edges[i][0]
        deps = [[] for _ in range(n)]
        for i in range(n):
            invoker_i = edges[i][0]
            for j in range(i):
                if edges[j][1] == invoker_i:
                    deps[i].append(j)

        precomputed.append({
            'id': p['id'],
            'n': n,
            'base_lats': base_lats,
            'comp_pairs': comp_pairs,
            'deps': deps,
        })
    return precomputed


def compute_path_latency_fast(precomp, comp_arch):
    """
    Fast latency calculation using precomputed path data.
    Only the penalty check (comp_arch lookup) happens at runtime.
    """
    n = precomp['n']
    if n == 0:
        return 0.0

    base_lats = precomp['base_lats']
    comp_pairs = precomp['comp_pairs']
    deps = precomp['deps']

    # Compute edge latencies with penalties
    lats = [0.0] * n
    for i in range(n):
        ca, cb = comp_pairs[i]
        lat = base_lats[i]
        if ca != cb and comp_arch.get(ca, 'on-prem') != comp_arch.get(cb, 'on-prem'):
            lat += 30.0
        lats[i] = lat

    # DP with precomputed deps
    dp = [0.0] * n
    for i in range(n):
        max_dep = 0.0
        for j in deps[i]:
            if dp[j] > max_dep:
                max_dep = dp[j]
        dp[i] = max_dep + lats[i]

    return max(dp)


def evaluate_peak_fast(precomputed_paths, comp_arch, threshold=150.0):
    """
    Fast version of evaluate_peak using precomputed path data.
    """
    n_viol = 0
    lat_max = 0.0
    for pc in precomputed_paths:
        lat = compute_path_latency_fast(pc, comp_arch)
        if lat > threshold:
            n_viol += 1
        if lat > lat_max:
            lat_max = lat
    return n_viol, lat_max


# ============================================================
# MIGRATION STATE EVALUATION
# ============================================================

def count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold=150.0):
    return sum(
        1 for p in parsed_paths
        if compute_path_latency(p['edges'], latencies, node_to_comp, comp_arch) > threshold
    )


def evaluate_peak(parsed_paths, latencies, node_to_comp, comp_arch, threshold=150.0):
    n_viol = 0
    lat_max = 0.0
    for p in parsed_paths:
        lat = compute_path_latency(p['edges'], latencies, node_to_comp, comp_arch)
        if lat > threshold:
            n_viol += 1
        if lat > lat_max:
            lat_max = lat
    return n_viol, lat_max


def evaluate_state(parsed_paths, latencies, node_to_comp, comp_arch, threshold=150.0):
    results = []
    for p in parsed_paths:
        lat = compute_path_latency(p['edges'], latencies, node_to_comp, comp_arch)
        results.append({
            'path_id': int(p['id']),
            'latencia': round(float(lat), 2),
            'cumple': bool(lat <= threshold)
        })
    return results


def identify_components_in_paths(parsed_paths, node_to_comp):
    comps = set()
    for p in parsed_paths:
        for a, b in p['edges']:
            if a in node_to_comp:
                comps.add(node_to_comp[a])
            if b in node_to_comp:
                comps.add(node_to_comp[b])
    return comps


# ============================================================
# RESULTS SAVING
# ============================================================

def save_plan(plan, name, output_dir=None):
    if output_dir is None:
        output_dir = os.path.dirname(__file__)

    rows = [{
        'step': p['paso'],
        'components': ';'.join(p['componentes']),
        'n_components': p['n_componentes'],
        'violators_after': p['violadores_despues'],
        'max_latency': round(p.get('latencia_max', 0), 2),
        'pct_compliant': round((259 - p['violadores_despues']) / 259 * 100, 1)
    } for p in plan]

    filepath = os.path.join(output_dir, f'plan_{name}.csv')
    pd.DataFrame(rows).to_csv(filepath, index=False)
    print(f"Plan saved to: {filepath}")


def print_summary(plan, name, time=None):
    v_final = plan[-1]['violadores_despues']
    max_v = max(p['violadores_despues'] for p in plan)
    step_max = next(p['paso'] for p in plan if p['violadores_despues'] == max_v)
    peak_lat = max(p.get('latencia_max', 0) for p in plan)
    step_peak_lat = next(
        (p['paso'] for p in plan if p.get('latencia_max', 0) == peak_lat), '?'
    )

    print(f"\n{'='*60}")
    print(f"SUMMARY - {name.upper()}")
    print(f"{'='*60}")
    print(f"  Total steps: {len(plan)}")
    print(f"  Final violators: {v_final}/259 ({(259-v_final)/259*100:.1f}% compliant)")
    print(f"  Peak violators: {max_v} (at step {step_max})")
    print(f"  Peak max latency: {peak_lat:.1f}ms (at step {step_peak_lat})")
    if time:
        print(f"  Computation time: {time:.1f}s")
