"""Verify every result of the current Daily Challenge against the live API."""
import csv
from collections import defaultdict
import json
import os
from pathlib import Path
from urllib.request import Request, urlopen

api = os.environ.get("MVP_API_URL", "http://127.0.0.1:18353").rstrip("/")
data_root = Path(__file__).resolve().parents[2] / "data"
data = data_root / "processed/minecraft-1.21.4"
source_root = data_root / "raw/minecraft-1.21.4/mcmeta/mcmeta-1.21.4-data-json"

def request(path, payload=None):
    body = json.dumps(payload).encode() if payload is not None else None
    req = Request(api + path, data=body, headers={'Content-Type': 'application/json'})
    with urlopen(req, timeout=15) as response:
        return json.load(response)

daily = request('/api/challenges/daily')
offers = {i['id'] for i in daily['items']}
group_members = defaultdict(set)
with (data / 'group_members.csv').open() as file:
    for row in csv.DictReader(file):
        group_members[row['groupId']].add(row['itemId'])

def choices(ingredient):
    if isinstance(ingredient, list):
        return set.union(*(choices(member) for member in ingredient))
    if ingredient.startswith('#'):
        return group_members[ingredient[1:]] & offers
    return {ingredient} & offers

outputs = set()
with (data / 'recipes.csv').open() as file:
    for row in csv.DictReader(file):
        # Use the vanilla source as an independent reference for the imported graph.
        namespace, recipe_name = row['id'].split(':', 1)
        source_file = source_root / 'data' / namespace / 'recipe' / (recipe_name + '.json')
        with source_file.open(encoding="utf-8") as original:
            source = json.load(original)
        if source['type'] == 'minecraft:crafting_shaped':
            grid = [None] * 9
            for y, line in enumerate(source['pattern']):
                for x, symbol in enumerate(line):
                    if symbol != ' ':
                        grid[3 * y + x] = choices(source['key'][symbol])
        else:
            grid = [choices(ingredient) for ingredient in source['ingredients']]
            grid += [None] * (9 - len(grid))
        if any(ids is not None and not ids for ids in grid):
            continue
        grid = [min(ids) if ids else None for ids in grid]
        result = request('/api/crafting/check', {'challengeId': daily['id'], 'grid': grid})
        assert result['valid'] and result['result']['id'] == source['result']['id'], (row['id'], result)
        outputs.add(result['result']['id'])
assert len(outputs) == daily['totalResults'], (len(outputs), daily['totalResults'])
print(f'All {len(outputs)} outputs are reachable in the live API with concrete grids.')
