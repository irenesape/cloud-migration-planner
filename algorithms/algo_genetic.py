#!/usr/bin/env python3
"""
algo_genetic.py - Genetic Algorithm for migration planning.

IDEA:
    Uses evolutionary principles: population of solutions, crossover,
    mutation, and selection to evolve towards better migration orders.
    Each generation keeps the best solutions and creates offspring.

ADVANTAGES:
    - Population-based: explores multiple solutions in parallel
    - Natural way to handle constraints and objectives
    - Can find non-obvious good solutions
    - Crossover preserves good partial solutions

DISADVANTAGES:
    - Slower than greedy (population × generations)
    - Parameter tuning needed (population size, mutation rate, generations)
    - Non-deterministic results (unless seed is fixed)

USAGE:
    python algo_genetic.py
"""

import time
import sys
import os
import random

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
    max_v = 0
    i = 0
    while i < len(order):
        step += 1
        batch = order[i:i + max_batch]
        i += max_batch
        for c in batch:
            comp_arch[c] = 'cloud'
        v = count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold)
        max_v = max(max_v, v)
        plan.append({
            'paso': step,
            'componentes': batch,
            'n_componentes': len(batch),
            'violadores_despues': v
        })
    return plan, max_v


def create_greedy_individual(components_to_migrate, parsed_paths, latencies,
                             node_to_comp, comp_to_arch, threshold):
    """Create initial greedy individual for population."""
    comp_arch = dict(comp_to_arch)
    scores = {}
    for comp in components_to_migrate:
        comp_arch[comp] = 'cloud'
        scores[comp] = count_violators(parsed_paths, latencies, node_to_comp, comp_arch, threshold)
        comp_arch[comp] = 'on-prem'
    return sorted(components_to_migrate, key=lambda c: scores[c])


def create_random_individual(components_to_migrate):
    """Create random individual for population."""
    order = list(components_to_migrate)
    random.shuffle(order)
    return order


def order_crossover(parent1, parent2):
    """Order crossover (OX) operator."""
    n = len(parent1)
    start = random.randint(0, n - 2)
    end = random.randint(start + 1, n - 1)
    child = [None] * n
    segment = set(parent1[start:end + 1])
    child[start:end + 1] = parent1[start:end + 1]
    pos = (end + 1) % n
    for elem in parent2:
        if elem not in segment:
            child[pos] = elem
            pos = (pos + 1) % n
    return child


def mutate(individual, prob_mutation=0.1):
    """Mutate individual by swapping two random positions."""
    if random.random() < prob_mutation:
        i = random.randint(0, len(individual) - 1)
        j = random.randint(0, len(individual) - 1)
        individual[i], individual[j] = individual[j], individual[i]
    return individual


def tournament_selection(population, fitness, k=3):
    """Select individual via tournament selection."""
    candidates = random.sample(range(len(population)), min(k, len(population)))
    best = min(candidates, key=lambda i: fitness[i])
    return population[best]


def run_genetic(parsed_paths, latencies, node_to_comp, comp_to_arch,
                components_to_migrate, threshold=150.0, max_batch=5,
                pop_size=20, generations=30,
                prob_mutation=0.15, seed=42):
    """Genetic algorithm for migration planning."""
    random.seed(seed)
    print(f"\n{'='*60}")
    print(f"RUNNING GENETIC ALGORITHM")
    print(f"{'='*60}")
    print(f"  Population: {pop_size}")
    print(f"  Generations: {generations}")
    print(f"  Prob. mutation: {prob_mutation}")
    print(f"  Components: {len(components_to_migrate)}")

    print(f"\nCreating initial population...")
    population = []
    ind_greedy = create_greedy_individual(
        components_to_migrate, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold
    )
    population.append(ind_greedy)
    for _ in range(pop_size - 1):
        population.append(create_random_individual(components_to_migrate))

    fitness = []
    for ind in population:
        _, peak = simulate_migration(
            ind, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
        )
        fitness.append(peak)

    best_global_fitness = min(fitness)
    best_global_idx = fitness.index(best_global_fitness)
    best_global = list(population[best_global_idx])

    print(f"Best initial fitness: {best_global_fitness} (peak violators)")
    print(f"Worst initial fitness: {max(fitness)}")
    print(f"Mean initial fitness: {sum(fitness)/len(fitness):.1f}")

    print(f"\nEvolving...")
    for gen in range(generations):
        new_population = []
        best_idx = fitness.index(min(fitness))
        new_population.append(list(population[best_idx]))
        while len(new_population) < pop_size:
            parent1 = tournament_selection(population, fitness)
            parent2 = tournament_selection(population, fitness)
            child = order_crossover(parent1, parent2)
            child = mutate(child, prob_mutation)
            new_population.append(child)

        population = new_population
        fitness = []
        for ind in population:
            _, peak = simulate_migration(
                ind, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
            )
            fitness.append(peak)

        gen_best = min(fitness)
        if gen_best < best_global_fitness:
            best_global_fitness = gen_best
            best_global_idx = fitness.index(gen_best)
            best_global = list(population[best_global_idx])

        if (gen + 1) % 5 == 0 or gen == generations - 1:
            print(f"  Gen {gen+1:>3}: best={min(fitness)}, "
                  f"mean={sum(fitness)/len(fitness):.1f}, "
                  f"worst={max(fitness)}, "
                  f"global_best={best_global_fitness}")

    best_plan, best_peak = simulate_migration(
        best_global, parsed_paths, latencies, node_to_comp, comp_to_arch, threshold, max_batch
    )
    comp_arch_final = dict(comp_to_arch)
    for c in best_global:
        comp_arch_final[c] = 'cloud'
    print(f"\nBest peak found: {best_peak} violators")
    return best_plan, comp_arch_final


if __name__ == "__main__":
    latencies, parsed_paths, node_to_comp, comp_to_arch = load_data()
    components_in_paths = identify_components_in_paths(parsed_paths, node_to_comp)
    onprem_components = [c for c in components_in_paths if comp_to_arch.get(c) == 'on-prem']
    print(f"\nOn-prem components in paths: {len(onprem_components)}")
    t0 = time.time()
    plan, arch_final = run_genetic(
        parsed_paths, latencies, node_to_comp, comp_to_arch, onprem_components,
        pop_size=20, generations=30, prob_mutation=0.15, seed=42
    )
    t = time.time() - t0
    print_summary(plan, 'genetic', t)
    save_plan(plan, 'genetic')
