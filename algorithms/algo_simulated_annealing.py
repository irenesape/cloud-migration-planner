#!/usr/bin/env python3
"""
algo_simulated_annealing.py - Simulated Annealing for migration planning.

IDEA:
    Starts with a greedy solution, then iteratively makes random swaps
    in the component migration order. Accepts worse solutions with decreasing
    probability as temperature cools down, allowing escape from local minima.

ADVANTAGES:
    - Can escape local minima unlike greedy
    - Probabilistic approach explores solution space well
    - Parameters (temperature, cooling) control exploration vs exploitation

DISADVANTAGES:
    - Slower than greedy (requires many evaluations)
    - Quality depends heavily on parameter tuning
    - Non-deterministic results (unless seed is fixed)

USAGE:
    python algo_simulated_annealing.py
"""

import time
import sys
import os
import random
import math

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, count_violators, identify_components_in_paths,
    save_plan, print_summary
)


def simulate_migration(order, parsed_paths, latencies, node_to_comp,
                       comp_to_arch, threshold=150.0, max_batch=5):
    """Simulate migration for given component order."""
    comp_arch = dict(comp_to_arch)
    plan = []
    step = 0
    max_violators = 0
    i = 0
    while i < len(order):
        step += 1
        batch = order[i:i + max_batch]
        i += max_batch
        for c in batch:
            comp_arch[c] = 'cloud'
        v = count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold)
        max_violators = max(max_violators, v)
        plan.append({
            'paso': step,
            'componentes': batch,
            'n_componentes': len(batch),
            'violadores_despues': v
        })
    return plan, max_violators


def run_simulated_annealing(parsed_paths, latencies, node_to_comp, comp_to_arch,
                            components_to_migrate, threshold=150.0, max_batch=5,
                            temp_initial=50.0, cooling=0.995,
                            iterations=500, seed=42):
    """Simulated annealing for migration planning."""
    random.seed(seed)
    print(f"\n{'='*60}")
    print(f"RUNNING SIMULATED ANNEALING")
    print(f"{'='*60}")
    print(f"  Initial temperature: {temp_initial}")
    print(f"  Cooling: {cooling}")
    print(f"  Iterations: {iterations}")
    print(f"  Components: {len(components_to_migrate)}")

    print(f"\nGenerating initial order (individual evaluation)...")
    comp_arch_temp = dict(comp_to_arch)
    scores = {}
    for comp in components_to_migrate:
        comp_arch_temp[comp] = 'cloud'
        scores[comp] = count_violators(parsed_paths, latencies, node_to_comp, comp_arch_temp, threshold)
        comp_arch_temp[comp] = 'on-prem'

    current_order = sorted(components_to_migrate, key=lambda c: scores[c])

    plan_current, peak_current = simulate_migration(
        current_order, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
    )

    best_order = list(current_order)
    best_peak = peak_current
    best_plan = plan_current

    print(f"Initial peak: {peak_current} violators")
    print(f"\nOptimizing...")

    temperature = temp_initial
    accepted = 0
    improved = 0

    for it in range(iterations):
        new_order = list(current_order)
        i = random.randint(0, len(new_order) - 1)
        j = random.randint(0, len(new_order) - 1)
        new_order[i], new_order[j] = new_order[j], new_order[i]

        _, new_peak = simulate_migration(
            new_order, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
        )

        delta = new_peak - peak_current
        if delta <= 0:
            accept = True
        else:
            prob = math.exp(-delta / temperature) if temperature > 0.01 else 0
            accept = random.random() < prob

        if accept:
            current_order = new_order
            peak_current = new_peak
            accepted += 1
            if new_peak < best_peak:
                best_order = list(new_order)
                best_peak = new_peak
                improved += 1

        temperature *= cooling

        if (it + 1) % 100 == 0:
            print(f"  Iter {it+1:>4}: T={temperature:.2f}, "
                  f"current_peak={peak_current}, best_peak={best_peak}, "
                  f"accepted={accepted}, improved={improved}")

    print(f"\nOptimization completed:")
    print(f"  Iterations: {iterations}")
    print(f"  Accepted: {accepted} ({accepted/iterations*100:.1f}%)")
    print(f"  Improvements found: {improved}")

    best_plan, _ = simulate_migration(
        best_order, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
    )

    comp_arch_final = dict(comp_to_arch)
    for c in best_order:
        comp_arch_final[c] = 'cloud'

    return best_plan, comp_arch_final


if __name__ == "__main__":
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()
    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")
    t0 = time.time()
    plan, arch_final = run_simulated_annealing(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components,
        temp_initial=50.0, cooling=0.995, iterations=500, seed=42
    )
    t = time.time() - t0
    print_summary(plan, 'simulated_annealing', t)
    save_plan(plan, 'simulated_annealing')
