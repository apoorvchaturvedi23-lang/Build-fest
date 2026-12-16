from typing import Any, Dict, List
from ..database import haversine_km
from ..models import MaintenanceTask


def optimize_task_route(tasks: List[MaintenanceTask]) -> Dict[str, Any]:
    """
    Genuine Nearest-Neighbor + 2-opt Traveling Salesperson route optimizer
    over geospatial coordinates of active maintenance tasks.
    Only returns computed distances and sequence; never fabricates routing claims.
    """
    if not tasks:
        return {"ordered_stops": [], "total_distance_km": 0.0, "algorithm": "Nearest-Neighbor + 2-Opt (Haversine)"}

    # Sort deterministically by priority first for tie-breaking / starting depot at highest priority task
    priority_rank = {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}
    sorted_tasks = sorted(tasks, key=lambda t: (priority_rank.get(t.priority, 4), t.id))

    n = len(sorted_tasks)
    if n == 1:
        t = sorted_tasks[0]
        return {
            "ordered_stops": [
                {
                    "order": 1,
                    "task_id": t.id,
                    "title": t.title,
                    "priority": t.priority,
                    "location_code": t.location.code,
                    "location_name": t.location.name,
                    "latitude": t.location.latitude,
                    "longitude": t.location.longitude,
                    "leg_distance_km": 0.0,
                }
            ],
            "total_distance_km": 0.0,
            "algorithm": "Nearest-Neighbor + 2-Opt (Haversine)",
        }

    # Precompute distance matrix
    dist = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            d = haversine_km(
                sorted_tasks[i].location.latitude,
                sorted_tasks[i].location.longitude,
                sorted_tasks[j].location.latitude,
                sorted_tasks[j].location.longitude,
            )
            dist[i][j] = d
            dist[j][i] = d

    # Nearest-neighbor construction starting from index 0 (highest priority)
    visited = [False] * n
    tour = [0]
    visited[0] = True
    for _ in range(n - 1):
        last = tour[-1]
        nxt = min((j for j in range(n) if not visited[j]), key=lambda j: dist[last][j])
        tour.append(nxt)
        visited[nxt] = True

    # 2-opt local improvement
    improved = True
    while improved:
        improved = False
        for i in range(1, n - 1):
            for j in range(i + 1, n):
                if j - i == 1:
                    continue
                before = dist[tour[i - 1]][tour[i]] + (dist[tour[j]][tour[j + 1]] if j + 1 < n else 0.0)
                after = dist[tour[i - 1]][tour[j]] + (dist[tour[i]][tour[j + 1]] if j + 1 < n else 0.0)
                if after + 1e-9 < before:
                    tour[i : j + 1] = reversed(tour[i : j + 1])
                    improved = True

    stops = []
    total_km = 0.0
    for idx, task_idx in enumerate(tour):
        t = sorted_tasks[task_idx]
        leg = 0.0 if idx == 0 else dist[tour[idx - 1]][task_idx]
        total_km += leg
        stops.append(
            {
                "order": idx + 1,
                "task_id": t.id,
                "title": t.title,
                "priority": t.priority,
                "location_code": t.location.code,
                "location_name": t.location.name,
                "latitude": t.location.latitude,
                "longitude": t.location.longitude,
                "leg_distance_km": round(leg, 3),
            }
        )

    return {
        "ordered_stops": stops,
        "total_distance_km": round(total_km, 3),
        "algorithm": "Nearest-Neighbor + 2-Opt (Haversine)",
    }
