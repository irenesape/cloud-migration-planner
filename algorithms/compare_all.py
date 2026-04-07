#!/usr/bin/env python3
"""
compare_all.py - Runs all algorithms and compares results.

USAGE:
    python compare_all.py
"""

import time
import sys
import os
import json

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, count_violators, identify_components_in_paths,
    save_plan, print_summary
)
from algo_greedy import run_greedy
from algo_impact import run_impact
from algo_clusters import run_clusters
from algo_beam_search import run_beam_search
from algo_simulated_annealing import run_simulated_annealing
from algo_genetic import run_genetic


def main():
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()
    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")
    v_baseline = count_violators(parsed_paths, latencies, node_to_comp, comp_to_arch)
    print(f"Baseline violators: {v_baseline}/259")

    algorithms = [
        ('greedy', lambda: run_greedy(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components)),
        ('impact', lambda: run_impact(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components)),
        ('clusters', lambda: run_clusters(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components)),
        ('beam_search', lambda: run_beam_search(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components, beam_width=3)),
        ('simulated_annealing', lambda: run_simulated_annealing(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components, iterations=500)),
        ('genetic', lambda: run_genetic(parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components, pop_size=20, generations=30)),
    ]

    results = {}
    for name, func in algorithms:
        print(f"\n{'#'*60}")
        print(f"# {name.upper()}")
        print(f"{'#'*60}")
        t0 = time.time()
        plan, arch = func()
        t = time.time() - t0
        v_final = plan[-1]['violadores_despues']
        max_v = max(p['violadores_despues'] for p in plan)
        peak_lat = max(p.get('latencia_max', 0) for p in plan)
        results[name] = {
            'plan': plan,
            'n_steps': len(plan),
            'v_final': v_final,
            'max_v': max_v,
            'peak_lat': round(peak_lat, 1),
            'time': round(t, 1)
        }
        print_summary(plan, name, t)
        save_plan(plan, name)

    print(f"\n{'='*70}")
    print(f"FINAL COMPARISON OF ALL ALGORITHMS")
    print(f"{'='*70}")
    print(f"Baseline: {v_baseline} violators / 259 paths\n")
    print(f"{'Algorithm':<20} {'Steps':>8} {'V.Final':>10} {'Peak Max':>10} {'Peak Lat':>10} {'Time':>10}")
    print("-" * 70)
    for name, r in results.items():
        print(f"{name:<20} {r['n_steps']:>8} {r['v_final']:>10} "
              f"{r['max_v']:>10} {r['peak_lat']:>8.1f}ms {r['time']:>8.1f}s")

    best_peak = min(results, key=lambda n: results[n]['max_v'])
    best_steps = min(results, key=lambda n: results[n]['n_steps'])
    fastest = min(results, key=lambda n: results[n]['time'])

    print(f"\n  Lowest peak during migration: {best_peak} ({results[best_peak]['max_v']})")
    print(f"  Fewest steps: {best_steps} ({results[best_steps]['n_steps']})")
    print(f"  Fastest: {fastest} ({results[fastest]['time']}s)")

    summary = {
        'baseline_violators': v_baseline,
        'total_paths': 259,
        'components_migrated': len(onprem_components),
        'algorithms': {
            n: {k: v for k, v in r.items() if k != 'plan'}
            for n, r in results.items()
        }
    }
    filepath = os.path.join(os.path.dirname(__file__), 'algorithm_comparison.json')
    with open(filepath, 'w') as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)
    print(f"\nSummary saved to: {filepath}")


if __name__ == "__main__":
    main()
