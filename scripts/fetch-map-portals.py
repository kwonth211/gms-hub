#!/usr/bin/env python3
"""How maps connect: data/map-portals.json, for "가는 길" (scripts/map-routes.mjs) on map pages and in Mushie's answers.

Reads every hunting map of data/monsters.json from maplestory.io's Classic World client data, then the maps their portals
lead to, one request at a time. Portal types: 1 = no visible portal (a door, a pipe, a hidden spot: stand there and press
up), 2 = the usual visible portal. Run again after a game update:  python3 scripts/fetch-map-portals.py
"""
import json, os, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API, UA, WAIT, CAP = "https://maplestory.io/api/MCW/1/map/", {"User-Agent": "gms-hub map data (https://gms-hub.com)"}, 1.2, 520
OUT = os.path.join(ROOT, "data/map-portals.json")


def get(mid):
    for n in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(API + str(mid), headers=UA), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
        except Exception as e:
            print("retry", mid, e, file=sys.stderr)
        time.sleep(5 * (n + 1))
    return None


def main():
    monsters = json.load(open(os.path.join(ROOT, "data/monsters.json")))["monsters"]
    queue = sorted({l["id"] for m in monsters for l in m.get("locations") or []})
    seen, maps = set(queue), {}
    while queue and len(maps) < CAP:
        mid = queue.pop(0)
        d = get(mid)
        time.sleep(WAIT)
        if not d:
            print("none", mid, flush=True)
            continue
        vr, ports = d.get("vrBounds") or {}, []
        for p in d.get("portals") or []:
            to = p and p.get("toMap")
            if not to or to == 999999999 or to == mid:
                continue
            ports.append([p["x"], p["y"], to, p.get("type"), p.get("toName") or ""])
            if to not in seen:
                seen.add(to); queue.append(to)
        fh = [f for f in (d.get("footholds") or {}).values() if f]
        xs = [v for f in fh for v in (f["x1"], f["x2"])] or [vr.get("left", 0), vr.get("right", 0)]
        ys = [v for f in fh for v in (f["y1"], f["y2"])] or [vr.get("top", 0), vr.get("bottom", 0)]
        maps[str(mid)] = {"name": d.get("name"), "street": d.get("streetName"), "town": bool(d.get("isTown")),
                          "box": [min(xs), min(ys), max(xs), max(ys)], "portals": ports,
                          "spots": {p["portalName"]: [p["x"], p["y"]] for p in d.get("portals") or [] if p and p.get("portalName") not in (None, "sp", "tp")}}
        if len(maps) % 25 == 0:
            print(len(maps), "read,", len(queue), "waiting", flush=True)
    # Some portals are missing from the data. Where you come out when walking back ("arrive") is where that entrance stands.
    for mid, m in maps.items():
        for x, y, to, kind, name in m["portals"]:
            spot = maps.get(str(to), {}).get("spots", {}).get(name)
            if spot:
                maps[str(to)].setdefault("arrive", []).append([int(mid), *spot, kind])
    for m in maps.values():
        m["portals"] = [p[:4] for p in m["portals"]]
        m.pop("spots")
    json.dump({"source": "maplestory.io MCW client data", "updated": time.strftime("%Y-%m-%d"), "maps": maps},
              open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print("map-portals.json:", len(maps), "maps,", len(queue), "not read")


if __name__ == "__main__":
    main()
