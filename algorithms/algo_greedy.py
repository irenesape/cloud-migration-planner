#!/usr/bin/env python3
"""
algo_greedy.py - Greedy Algorithm for migration planning.

IDEA:
    In each step, evaluates ALL pending migration components
    individually. Sorts by the one generating fewest violators when migrated.
    Takes the best 5 (max_batch) and migrates them together.

ADVANTAGES:
    - Simple to understand and implement
    - Good solution in most cases
    - Fast (one evaluation per component per step)

DISADVANTAGES:
    - Does not consider combinations (migrating A+B together may be better than A alone + B alone)
    - Can get trapped in local minima
    - Order is decided once (does not reorder afterwards)

COMPLEXITY:
    O(P * C * N) where:
    - P = number of paths (259)
    - C = number of components to migrate (~473)
    - N = number of edges per path (variable)

USAGE:
    python algo_greedy.py
"""

import time
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, count_violators, evaluate_peak, identify_components_in_paths,
    save_plan, print_summary, precompute_paths, evaluate_peak_fast
)


def run_greedy(parsed_paths, latencies, node_to_comp, comp_to_arch,
               components_to_migrate, threshold=150.0, max_batch=5):
    """Optimized greedy algorithm with precomputation."""
    precomp = precompute_paths(parsed_paths, latencies, node_to_comp)
    comp_arch = dict(comp_to_arch)
    plan = []
    step = 0

    print(f"\n{'='*60}")
    print(f"RUNNING GREEDY (optimized)")
    print(f"{'='*60}")
    v_initial, lat_initial = evaluate_peak_fast(precomp, comp_arch, threshold)
    print(f"Components to migrate: {len(components_to_migrate)}")
    print(f"Initial violators: {v_initial}/259, max latency: {lat_initial:.1f}ms")

    print(f"\nEvaluating {len(components_to_migrate)} components individually...")
    scores = {}
    for i, comp in enumerate(components_to_migrate):
        comp_arch[comp] = 'cloud'
        v, lat = evaluate_peak_fast(precomp, comp_arch, threshold)
        scores[comp] = (v, lat)
        comp_arch[comp] = 'on-prem'

        if (i + 1) % 100 == 0:
            print(f"  Evaluated {i+1}/{len(components_to_migrate)}...")

    ranked = sorted(components_to_migrate, key=lambda c: scores[c])

    print(f"\nTop 5 best to migrate first:")
    for c in ranked[:5]:
        print(f"  {c}: {scores[c][0]} violators, {scores[c][1]:.1f}ms max")
    print(f"Top 5 worst (migrate last):")
    for c in ranked[-5:]:
        print(f"  {c}: {scores[c][0]} violators, {scores[c][1]:.1f}ms max")

    print(f"\nMigrating with optimal batch size per stage (max {max_batch})...")
    i = 0
    while i < len(ranked):
        step += 1
        candidates = ranked[i:i + max_batch]

        best_batch = None
        best_v = float('inf')
        best_lat = float('inf')
        for size in range(1, len(candidates) + 1):
            trial = candidates[:size]
            for c in trial:
                comp_arch[c] = 'cloud'
            v, lat = evaluate_peak_fast(precomp, comp_arch, threshold)
            for c in trial:
                comp_arch[c] = 'on-prem'
            if (v, lat) <= (best_v, best_lat):
                best_v = v
                best_lat = lat
                best_batch = trial

        for c in best_batch:
            comp_arch[c] = 'cloud'
        i += len(best_batch)

        if step % 20 == 0 or i >= len(ranked):
            print(f"  Step {step:>3}: {len(best_batch)} comps migrated -> "
                  f"{best_v} violators, peak {best_lat:.1f}ms "
                  f"({(259-best_v)/259*100:.1f}% compliant)")

        plan.append({
            'paso': step,
            'componentes': best_batch,
            'n_componentes': len(best_batch),
            'violadores_despues': best_v,
            'latencia_max': best_lat
        })

    return plan, comp_arch


if __name__ == "__main__":
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()

    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")

    t0 = time.time()
    plan, arch_final = run_greedy(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components
    )
    t = time.time() - t0

    print_summary(plan, 'greedy', t)
    save_plan(plan, 'greedy')
