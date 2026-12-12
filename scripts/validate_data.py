import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
tools = json.loads((root / "data" / "tools.json").read_text(encoding="utf-8"))
recipes = json.loads((root / "data" / "recipes.json").read_text(encoding="utf-8"))

def fail(msg):
    print(msg)
    sys.exit(1)

if not isinstance(tools, list) or not tools:
    fail("Error: tools.json must be a non-empty list")
required = {"name", "category", "description", "pricing", "url"}
seen = set()
for i, item in enumerate(tools, 1):
    missing = required - item.keys()
    if missing:
        fail(f"Tool {i} missing: {', '.join(sorted(missing))}")
    if item["name"] in seen:
        fail(f"Duplicate tool: {item['name']}")
    seen.add(item["name"])
    if item["pricing"] not in {"Free", "Freemium", "Paid"}:
        fail(f"Invalid pricing for {item['name']}")
    if not item["url"].startswith("https://"):
        fail(f"URL must use HTTPS: {item['name']}")

if not isinstance(recipes, list) or not recipes:
    fail("Error: recipes.json must be a non-empty list")
recipe_ids = set()
recipe_required = {"id", "title", "category", "level", "time", "summary", "tools", "tags", "steps", "free_route", "safety"}
for i, recipe in enumerate(recipes, 1):
    missing = recipe_required - recipe.keys()
    if missing:
        fail(f"Recipe {i} missing: {', '.join(sorted(missing))}")
    if recipe["id"] in recipe_ids:
        fail(f"Duplicate recipe id: {recipe['id']}")
    recipe_ids.add(recipe["id"])
    if recipe["level"] not in {"Beginner", "Intermediate"}:
        fail(f"Invalid level: {recipe['id']}")
    if not recipe["steps"] or not all(isinstance(step, str) and step.strip() for step in recipe["steps"]):
        fail(f"Empty steps: {recipe['id']}")
    if not recipe["tools"]:
        fail(f"Recipe has no tools: {recipe['id']}")

print(f"OK: validated {len(tools)} tools and {len(recipes)} recipes")
