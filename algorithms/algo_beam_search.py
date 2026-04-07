#!/usr/bin/env python3
"""
algo_beam_search.py - Beam Search Algorithm for migration planning.

IDEA:
    An improvement over greedy. Instead of keeping ONE single solution
    in each step, it maintains the K best (beam_width). This allows
    exploring more options without the combinatorial explosion of brute force.

    Example with beam_width=3:
    - Step 1: Tests migrating each component → keeps the 3 best states
    - Step 2: For EACH of the 3 states, tests migrating each component
              → from all results, keeps the 3 best
    - Repeats until all components migrated

ADVANTAGES:
    - Better than greedy because it explores more options
    - Controllable: beam_width=1 is greedy, beam_width=∞ is brute force
    - Can find solutions that greedy misses

DISADVANTAGES:
    - Slower than greedy (×beam_width)
    - Does not guarantee global optimum
    - Memory proportional to beam_width

COMPLEXITY:
    O(K * C * P * N) per step, where K = beam_width
    With K=3 and 473 components, is ~3x slower than greedy.

USAGE:
    python algo_beam_search.py
"""

import time
import sys
import os
import copy

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, count_violators, evaluate_peak, identify_components_in_paths,
    save_plan, print_summary, precompute_paths, evaluate_peak_fast
)


def run_beam_search(parsed_paths, latencies, node_to_comp, comp_to_arch,
                    components_to_migrate, threshold=150.0, max_batch=5, beam_width=3):
    precomp = precompute_paths(parsed_paths, latencies, node_to_comp)

    print(f"\n{'='*60}")
    print(f"RUNNING BEAM SEARCH (beam_width={beam_width}, optimized)")
    print(f"{'='*60}")

    v_initial, lat_initial = evaluate_peak_fast(precomp, comp_to_arch, threshold)
    print(f"Components to migrate: {len(components_to_migrate)}")
    print(f"Initial violators: {v_initial}/259, max latency: {lat_initial:.1f}ms")

    initial_state = {
        'comp_arch': dict(comp_to_arch),
        'remaining': set(components_to_migrate),
        'plan': [],
        'score': v_initial,
        'lat_max': lat_initial
    }
    beam = [initial_state]

    step = 0

    while any(s['remaining'] for s in beam):
        step += 1
        new_states = []

        for state in beam:
            if not state['remaining']:
                new_states.append(state)
                continue

            scores = {}
            for comp in state['remaining']:
                state['comp_arch'][comp] = 'cloud'
                v, lat = evaluate_peak_fast(precomp, state['comp_arch'], threshold)
                scores[comp] = (v, lat)
                state['comp_arch'][comp] = 'on-prem'

            ranked = sorted(state['remaining'], key=lambda c: scores[c])

            best_batch = None
            best_v = float('inf')
            best_lat = float('inf')
            for size in range(1, min(max_batch, len(ranked)) + 1):
                trial = ranked[:size]
                trial_arch = dict(state['comp_arch'])
                for c in trial:
                    trial_arch[c] = 'cloud'
                v, lat = evaluate_peak_fast(precomp, trial_arch, threshold)
                if (v, lat) <= (best_v, best_lat):
                    best_v = v
                    best_lat = lat
                    best_batch = trial

            new_arch = dict(state['comp_arch'])
            for c in best_batch:
                new_arch[c] = 'cloud'

            new_state = {
                'comp_arch': new_arch,
                'remaining': state['remaining'] - set(best_batch),
                'plan': state['plan'] + [{
                    'paso': step,
                    'componentes': best_batch,
                    'n_componentes': len(best_batch),
                    'violadores_despues': best_v,
                    'latencia_max': best_lat
                }],
                'score': best_v,
                'lat_max': best_lat
            }
            new_states.append(new_state)

            if len(ranked) > max_batch:
                alt_candidates = ranked[1:]
                alt_best = None
                alt_best_v = float('inf')
                alt_best_lat = float('inf')
                for size in range(1, min(max_batch, len(alt_candidates)) + 1):
                    trial = alt_candidates[:size]
                    trial_arch = dict(state['comp_arch'])
                    for c in trial:
                        trial_arch[c] = 'cloud'
                    v, lat = evaluate_peak_fast(precomp, trial_arch, threshold)
                    if (v, lat) <= (alt_best_v, alt_best_lat):
                        alt_best_v = v
                        alt_best_lat = lat
                        alt_best = trial

                alt_arch = dict(state['comp_arch'])
                for c in alt_best:
                    alt_arch[c] = 'cloud'
                alt_state = {
                    'comp_arch': alt_arch,
                    'remaining': state['remaining'] - set(alt_best),
                    'plan': state['plan'] + [{
                        'paso': step,
                        'componentes': alt_best,
                        'n_componentes': len(alt_best),
                        'violadores_despues': alt_best_v,
                        'latencia_max': alt_best_lat
                    }],
                    'score': alt_best_v,
                    'lat_max': alt_best_lat
                }
                new_states.append(alt_state)

        new_states.sort(key=lambda s: (s['score'], s['lat_max']))
        beam = new_states[:beam_width]

        if step % 20 == 0 or not beam[0]['remaining']:
            best = beam[0]
            print(f"  Step {step:>3}: best={best['score']} violators, "
                  f"peak={best['lat_max']:.1f}ms, "
                  f"{len(best['remaining'])} remaining, "
                  f"{len(beam)} states in beam")

    best = min(beam, key=lambda s: (s['score'], max(
        p.get('latencia_max', 0) for p in s['plan']
    ) if s['plan'] else 0))
    return best['plan'], best['comp_arch']


if __name__ == "__main__":
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()

    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")

    t0 = time.time()
    plan, arch_final = run_beam_search(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components,
        beam_width=3
    )
    t = time.time() - t0

    print_summary(plan, 'beam_search', t)
    save_plan(plan, 'beam_search')
