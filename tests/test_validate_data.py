"""Independent acceptance tests against IZZOPAC's real JSON validator.

The public source data is copied into a temporary directory per invocation.
No network, sales transactions or repository writes.
"""
import copy,json,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
TOOLS=json.loads((ROOT/'data/tools.json').read_text())
RECIPES=json.loads((ROOT/'data/recipes.json').read_text())

class ValidatorTests(unittest.TestCase):
    def run_case(self, mutate=None):
        for optimized in (False,True):
            with self.subTest(optimized=optimized),tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp);(root/'scripts').mkdir();(root/'data').mkdir()
                shutil.copyfile(ROOT/'scripts/validate_data.py',root/'scripts/validate_data.py')
                t,r=copy.deepcopy(TOOLS),copy.deepcopy(RECIPES)
                if mutate:mutate(t,r)
                (root/'data/tools.json').write_text(json.dumps(t),encoding='utf-8')
                (root/'data/recipes.json').write_text(json.dumps(r),encoding='utf-8')
                cmd=[sys.executable,*(['-O'] if optimized else []),str(root/'scripts/validate_data.py')]
                p=subprocess.run(cmd,cwd=root,capture_output=True,text=True,timeout=10)
                if mutate:self.assertNotEqual(p.returncode,0,'Invalid directory accepted')
                else:
                    self.assertEqual(p.returncode,0,p.stderr)
                    self.assertIn('OK: validated ',p.stdout)
    def test_valid(self):self.run_case()
    def test_duplicate_tool(self):self.run_case(lambda t,r:t.append(copy.deepcopy(t[0])))
    def test_invalid_pricing(self):self.run_case(lambda t,r:t[0].update(pricing='UNKNOWN'))
    def test_non_https(self):self.run_case(lambda t,r:t[0].update(url='http://example.invalid'))
    def test_duplicate_recipe(self):self.run_case(lambda t,r:r.append(copy.deepcopy(r[0])))
    def test_empty_steps(self):self.run_case(lambda t,r:r[0].update(steps=[]))
    def test_no_tools(self):self.run_case(lambda t,r:r[0].update(tools=[]))
    def test_invalid_level(self):self.run_case(lambda t,r:r[0].update(level='UNKNOWN'))
    def test_missing_tool_description(self):self.run_case(lambda t,r:t[0].pop('description'))
    def test_missing_recipe_summary(self):self.run_case(lambda t,r:r[0].pop('summary'))
