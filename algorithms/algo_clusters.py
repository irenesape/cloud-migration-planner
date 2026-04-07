#!/usr/bin/env python3
"""
algo_clusters.py - Cluster-Based Migration Algorithm.

IDEA:
    Groups communicating components into clusters and migrates them
    together to preserve communication locality.

ADVANTAGES:
    - Respects existing component relationships
    - May reduce latency by keeping communicating components together
    - Easier to reason about interconnected systems

DISADVANTAGES:
    - Communication patterns may change post-migration
    - Graph analysis adds computational overhead
    - May not be optimal for latency

USAGE:
    python algo_clusters.py
"""

import time
import sys
import os
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    load_data, count_violators, identify_components_in_paths,
    save_plan, print_summary
)


def build_communication_graph(parsed_paths, node_to_comp, components_to_migrate):
    """Build communication graph between components."""
    comps_set = set(components_to_migrate)
    comm = defaultdict(lambda: defaultdict(int))
    for p in parsed_paths:
        for a, b in p['edges']:
            ca = node_to_comp.get(a, '?')
            cb = node_to_comp.get(b, '?')
            if ca != cb and ca in comps_set and cb in comps_set:
                comm[ca][cb] += 1
                comm[cb][ca] += 1
    return comm


def form_clusters(comm, components_to_migrate, max_batch=5):
    """Form clusters based on communication affinity."""
    remaining = set(components_to_migrate)
    clusters = []
    while remaining:
        best_comp = None
        best_total = -1
        for c in remaining:
            total = sum(comm[c][other] for other in remaining if other != c)
            if total > best_total:
                best_total = total
                best_comp = c
        if best_comp is None or best_total == 0:
            clusters.extend([[c] for c in remaining])
            break
        cluster = [best_comp]
        remaining.discard(best_comp)
        while len(cluster) < max_batch and remaining:
            best_neighbor = None
            best_affinity = 0
            for candidate in remaining:
                affinity = sum(comm[member].get(candidate, 0) for member in cluster)
                if affinity > best_affinity:
                    best_affinity = affinity
                    best_neighbor = candidate
            if best_neighbor is None or best_affinity == 0:
                break
            cluster.append(best_neighbor)
            remaining.discard(best_neighbor)
        clusters.append(cluster)
    return clusters


def run_clusters(parsed_paths, latencies, node_to_comp, comp_to_arch,
                 components_to_migrate, threshold=150.0, max_batch=5):
    """Cluster-based migration algorithm."""
    comp_arch = dict(comp_to_arch)
    plan = []
    step = 0

    print(f"\n{'='*60}")
    print(f"RUNNING CLUSTERS")
    print(f"{'='*60}")

    print(f"Building communication graph...")
    comm = build_communication_graph(parsed_paths, node_to_comp, components_to_migrate)
    comps_with_connections = sum(1 for c in components_to_migrate if sum(comm[c].values()) > 0)
    print(f"  Components with connections: {comps_with_connections}/{len(components_to_migrate)}")

    print(f"Forming clusters...")
    clusters = form_clusters(comm, components_to_migrate, max_batch)
    sizes = [len(c) for c in clusters]
    print(f"  Clusters formed: {len(clusters)}")
    print(f"  Average size: {sum(sizes)/len(sizes):.1f}")
    print(f"  Clusters of 1: {sum(1 for s in sizes if s == 1)}")
    print(f"  Clusters of 2-4: {sum(1 for s in sizes if 2 <= s <= 4)}")
    print(f"  Clusters of 5: {sum(1 for s in sizes if s == 5)}")

    v_initial = count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold)
    print(f"\nInitial violators: {v_initial}/259")

    print(f"Migrating clusters...")
    for cluster in clusters:
        step += 1
        for c in cluster:
            comp_arch[c] = 'cloud'
        v = count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold)
        if step % 50 == 0 or step == len(clusters):
            print(f"  Step {step:>3}: cluster of {len(cluster)} -> "
                  f"{v} violators ({(259-v)/259*100:.1f}% compliant)")
        plan.append({
            'paso': step,
            'componentes': cluster,
            'n_componentes': len(cluster),
            'violadores_despues': v
        })
    return plan, comp_arch


if __name__ == "__main__":
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()
    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")
    t0 = time.time()
    plan, arch_final = run_clusters(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components
    )
    t = time.time() - t0
    print_summary(plan, 'clusters', t)
    save_plan(plan, 'clusters')
