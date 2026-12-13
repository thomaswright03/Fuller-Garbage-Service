"""
Zoning with Google OR-Tools (capacitated vehicle routing).

Each pickup day is solved on its own. Every "vehicle" is one zone: it visits at most `cap` houses,
and the route it drives is the walking order inside that zone. Minimizing total walking distance
plus a fixed cost per zone gives tight zones that follow the street, and no more zones than needed.
Crossing a major road or canal costs a big penalty, so zones stay on one side of them.
Afterwards each zone is checked against the distance limit (two farthest houses at most `maxMiles`
apart) and cut where needed; zones smaller than `minSize` are dropped and their houses reported.

Input (stdin, JSON):
  { "houses": [{"id", "lat", "lng", "day"}], "cap": 20, "maxMiles": 0.5, "minSize": 3,
    "barriers": [[[lat, lng], ...], ...], "timeLimit": 10 }
Output (stdout, JSON):
  { "zones": [{"day", "ids": [... in walking order], "walkMiles", "span"}], "unplaced": [{"id", "reason"}] }

Later this can run as a Vercel Python function (api/zone.py) with the same input and output.
"""
import json
import math
import sys

import numpy as np
from ortools.constraint_solver import pywrapcp, routing_enums_pb2

MI_PER_DEG_LAT = 69.05
CROSS_PENALTY_MI = 5.0  # crossing a major road or canal: treated as 5 extra miles
ZONE_COST_MI = 0.25  # each extra zone costs as much as walking a quarter mile
DROP_PENALTY_MI = 3.0  # leaving a house out costs 3 miles (only very isolated houses get left out)


def to_xy(lat, lng, lat0):
    return np.stack([np.asarray(lng) * MI_PER_DEG_LAT * math.cos(math.radians(lat0)), np.asarray(lat) * MI_PER_DEG_LAT], axis=-1)


def crossing_matrix(pts, segs):
    """crosses[i, j] is True when the straight line from house i to house j crosses a barrier segment."""
    n = len(pts)
    out = np.zeros((n, n), dtype=bool)
    if not len(segs) or n < 2:
        return out
    a, b = segs[:, 0, :], segs[:, 1, :]
    smin, smax = np.minimum(a, b), np.maximum(a, b)

    def orient(p, q, r):  # sign of cross product (q - p) x (r - p), broadcast
        return (q[..., 0] - p[..., 0]) * (r[..., 1] - p[..., 1]) - (q[..., 1] - p[..., 1]) * (r[..., 0] - p[..., 0])

    for i in range(n):
        p = pts[i]
        q = pts[i + 1:]
        if not len(q):
            break
        lo = np.minimum(p, q)[:, None, :]
        hi = np.maximum(p, q)[:, None, :]
        near = ~((smax[None, :, 0] < lo[..., 0]) | (smin[None, :, 0] > hi[..., 0]) | (smax[None, :, 1] < lo[..., 1]) | (smin[None, :, 1] > hi[..., 1]))
        if not near.any():
            continue
        P = np.broadcast_to(p, q.shape)[:, None, :]
        Q = q[:, None, :]
        A, B = a[None, :, :], b[None, :, :]
        d1, d2 = orient(A, B, P), orient(A, B, Q)
        d3, d4 = orient(P, Q, A), orient(P, Q, B)
        hit = near & (d1 * d2 < 0) & (d3 * d4 < 0)
        row = hit.any(axis=1)
        out[i, i + 1:] = row
        out[i + 1:, i] = row
    return out


def span(xy):
    if len(xy) < 2:
        return 0.0
    d = np.sqrt(((xy[:, None, :] - xy[None, :, :]) ** 2).sum(-1))
    return float(d.max())


def fill_day(houses, cap, segs_xy, lat0, seconds):
    """Pay is per zone: one shortest walk through all of the day's houses (OR-Tools TSP), cut every `cap` houses."""
    n = len(houses)
    xy = to_xy([h["lat"] for h in houses], [h["lng"] for h in houses], lat0)
    dist = np.sqrt(((xy[:, None, :] - xy[None, :, :]) ** 2).sum(-1))
    cost = dist + crossing_matrix(xy, segs_xy) * CROSS_PENALTY_MI
    scale = 10000
    m = np.zeros((n + 1, n + 1))
    m[1:, 1:] = cost
    M = (m * scale).round().astype(np.int64)
    mgr = pywrapcp.RoutingIndexManager(n + 1, 1, 0)
    rt = pywrapcp.RoutingModel(mgr)
    cb = rt.RegisterTransitCallback(lambda i, j: int(M[mgr.IndexToNode(i), mgr.IndexToNode(j)]))
    rt.SetArcCostEvaluatorOfAllVehicles(cb)
    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.FromMilliseconds(max(500, int(seconds * 1000)))
    sol = rt.SolveWithParameters(params)
    order = []
    idx = rt.Start(0)
    while sol and not rt.IsEnd(idx):
        node = mgr.IndexToNode(idx)
        if node:
            order.append(node - 1)
        idx = sol.Value(rt.NextVar(idx))
    if len(order) < n:
        order = list(range(n))
    zones = []
    for i in range(0, n, cap):
        piece = order[i:i + cap]
        walk = float(sum(dist[piece[k], piece[k + 1]] for k in range(len(piece) - 1)))
        zones.append({"day": houses[piece[0]]["day"], "ids": [houses[k]["id"] for k in piece], "walkMiles": round(walk, 3), "span": round(span(xy[piece]), 3)})
    return zones, []


def solve_day(houses, cap, max_miles, min_size, segs_xy, lat0, seconds):
    n = len(houses)
    xy = to_xy([h["lat"] for h in houses], [h["lng"] for h in houses], lat0)
    dist = np.sqrt(((xy[:, None, :] - xy[None, :, :]) ** 2).sum(-1))
    cost = dist + crossing_matrix(xy, segs_xy) * CROSS_PENALTY_MI
    scale = 10000  # miles -> integer units (1/10000 mi, about half a foot)

    # Node 0 is a virtual start/end with zero cost to every house, so routes are open paths.
    m = np.zeros((n + 1, n + 1))
    m[1:, 1:] = cost
    M = (m * scale).round().astype(np.int64)
    vehicles = max(1, math.ceil(n / cap) * 2)
    mgr = pywrapcp.RoutingIndexManager(n + 1, vehicles, 0)
    rt = pywrapcp.RoutingModel(mgr)
    cb = rt.RegisterTransitCallback(lambda i, j: int(M[mgr.IndexToNode(i), mgr.IndexToNode(j)]))
    rt.SetArcCostEvaluatorOfAllVehicles(cb)
    rt.SetFixedCostOfAllVehicles(int(ZONE_COST_MI * scale))
    dem = rt.RegisterUnaryTransitCallback(lambda i: 0 if mgr.IndexToNode(i) == 0 else 1)
    rt.AddDimensionWithVehicleCapacity(dem, 0, [cap] * vehicles, True, "houses")
    # Keep each route's walk within reach of the distance limit (both sides of a street plus some slack).
    rt.AddDimension(cb, 0, int(max_miles * 3 * scale), True, "walk")
    for node in range(1, n + 1):
        rt.AddDisjunction([mgr.NodeToIndex(node)], int(DROP_PENALTY_MI * scale))

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.FromMilliseconds(max(500, int(seconds * 1000)))
    sol = rt.SolveWithParameters(params)

    zones, unplaced, seen = [], [], set()
    if sol:
        for v in range(vehicles):
            idx = rt.Start(v)
            route = []
            while not rt.IsEnd(idx):
                node = mgr.IndexToNode(idx)
                if node:
                    route.append(node - 1)
                idx = sol.Value(rt.NextVar(idx))
            if not route:
                continue
            # Enforce the distance limit: walk the route in order and start a new piece when a house
            # would stretch the piece past max_miles.
            pieces, cur = [], []
            for k in route:
                if cur and (dist[k, cur].max() > max_miles):
                    pieces.append(cur)
                    cur = []
                cur.append(k)
            if cur:
                pieces.append(cur)
            for piece in pieces:
                seen.update(piece)
                if len(piece) < min_size:
                    unplaced += [{"id": houses[k]["id"], "reason": f"Not enough {houses[k]['day']} customers nearby for a zone (fewer than {min_size})"} for k in piece]
                    continue
                walk = float(sum(dist[piece[i], piece[i + 1]] for i in range(len(piece) - 1)))
                zones.append({"day": houses[piece[0]]["day"], "ids": [houses[k]["id"] for k in piece], "walkMiles": round(walk, 3), "span": round(span(xy[piece]), 3)})
    for k in range(n):
        if k not in seen:
            unplaced.append({"id": houses[k]["id"], "reason": "Too far from other customers with the same pickup day"})
    return zones, unplaced


def main():
    req = json.load(sys.stdin)
    houses = [h for h in req["houses"] if h.get("day")]
    cap, max_miles, min_size = int(req.get("cap", 20)), float(req.get("maxMiles", 0.5)), int(req.get("minSize", 3))
    total = float(req.get("timeLimit", 10))
    lat0 = float(np.mean([h["lat"] for h in houses])) if houses else 33.5
    segs = []
    for line in req.get("barriers", []):
        for i in range(1, len(line)):
            segs.append([line[i - 1], line[i]])
    segs_xy = to_xy(np.array([[s[0][0], s[1][0]] for s in segs]), np.array([[s[0][1], s[1][1]] for s in segs]), lat0) if segs else np.zeros((0, 2, 2))
    by_day = {}
    for h in houses:
        by_day.setdefault(h["day"], []).append(h)
    zones, unplaced = [], [{"id": h["id"], "reason": "No pickup day on file"} for h in req["houses"] if not h.get("day")]
    for day, hs in sorted(by_day.items()):
        secs = total * len(hs) / max(1, len(houses))
        z, u = fill_day(hs, cap, segs_xy, lat0, secs) if req.get("fill") else solve_day(hs, cap, max_miles, min_size, segs_xy, lat0, secs)
        zones += z
        unplaced += u
    json.dump({"zones": zones, "unplaced": unplaced}, sys.stdout)


if __name__ == "__main__":
    main()
