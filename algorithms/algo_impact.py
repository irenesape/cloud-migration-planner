#!/usr/bin/env python3
"""
algo_impact.py - Impact-Based Migration Algorithm.

IDEA:
    Classifies components based on how many VIOLATING paths they appear in.
    Migrates first those that do NOT appear in any violator (zero risk),
    then those with low impact, and finally critical ones.

ADVANTAGES:
    - Very intuitive: "first the easy, then the difficult"
    - Minimizes risk in early phases
    - Allows establishing cloud infrastructure with non-critical components

DISADVANTAGES:
    - Does not optimize order within each group
    - Last batches (critical components) may cause high peaks
    - Does not consider interactions between components

COMPLEXITY:
    O(P * N) for classification + O(P * C_batch * N) for migration
    Faster than greedy because it does not evaluate each component individually.

USAGE:
    python algo_impact.py
"""

import time
import sys
import os
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, compute_path_latency, count_violators, evaluate_peak,
    identify_components_in_paths, save_plan, print_summary,
    precompute_paths, evaluate_peak_fast
)


def run_impact(parsed_paths, latencies, node_to_comp, comp_to_arch,
               components_to_migrate, threshold=150.0, max_batch=5):
    """Impact-based migration algorithm with precomputation."""
    precomp = precompute_paths(parsed_paths, latencies, node_to_comp)
    comp_arch = dict(comp_to_arch)
    plan = []
    step = 0

    print(f"\n{'='*60}")
    print(f"RUNNING IMPACT-BASED (optimized)")
    print(f"{'='*60}")

    # Step 1: Identify violating paths and components
    comp_in_violators = defaultdict(int)
    n_violators = 0

    for p in parsed_paths:
        lat = compute_path_latency(p['edges'], latencies, node_to_comp, comp_arch)
        if lat > threshold:
            n_violators += 1
            nodes = set()
            for a, b in p['edges']:
                nodes.add(a)
                nodes.add(b)
            for n in nodes:
                if n in node_to_comp:
                    comp_in_violators[node_to_comp[n]] += 1

    print(f"Initial violators: {n_violators}/259")

    # Step 2: Classify components
    no_impact = []
    low_impact = []
    medium_impact = []
    high_impact = []

    for c in components_to_migrate:
        n = comp_in_violators.get(c, 0)
        if n == 0:
            no_impact.append(c)
        elif n <= 2:
            low_impact.append(c)
        elif n <= 5:
            medium_impact.append(c)
        else:
            high_impact.append(c)

    print(f"\nClassification of {len(components_to_migrate)} components:")
    print(f"  No impact (0 violators):      {len(no_impact)}")
    print(f"  Low impact (1-2 violators):    {len(low_impact)}")
    print(f"  Medium impact (3-5 violators): {len(medium_impact)}")
    print(f"  High impact (>5 violators):    {len(high_impact)}")

    low_impact.sort(key=lambda c: comp_in_violators.get(c, 0))
    medium_impact.sort(key=lambda c: comp_in_violators.get(c, 0))
    high_impact.sort(key=lambda c: comp_in_violators.get(c, 0))

    order = no_impact + low_impact + medium_impact + high_impact

    # Step 3: Migrate with precomputation
    print(f"\nMigrating with optimal batch size (max {max_batch}, optimized)...")
    i = 0
    while i < len(order):
        step += 1
        candidates = order[i:i + max_batch]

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

        if step % 20 == 0 or i >= len(order):
            migrated = i
            if migrated <= len(no_impact):
                phase = "NO IMPACT"
            elif migrated <= len(no_impact) + len(low_impact):
                phase = "LOW IMPACT"
            elif migrated <= len(no_impact) + len(low_impact) + len(medium_impact):
                phase = "MEDIUM IMPACT"
            else:
                phase = "HIGH IMPACT"
            print(f"  Step {step:>3}: {len(best_batch)} comps [{phase}] -> "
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
    plan, arch_final = run_impact(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components
    )
    t = time.time() - t0

    print_summary(plan, 'impact', t)
    save_plan(plan, 'impact')
