"""阻止底层模块反向引用组合根和业务调用方。"""
from pathlib import Path
import unittest


class ModuleBoundaryTest(unittest.TestCase):
    def test_layer_dependencies(self):
        """只检查会重建已知循环的反向引用。"""
        root = Path(__file__).resolve().parents[1] / "rust" / "src"
        forbidden = dict.fromkeys("bindings hands history hub mcp transfer tunnel".split(), "state")
        forbidden.update(store="updater", download_grant="sftp")
        for module, parent in forbidden.items():
            with self.subTest(module=module):
                code = (root / f"{module}.rs").read_text(encoding="utf-8")
                self.assertNotIn(f"crate::{parent}::", code, msg=f"{module} 反向依赖 {parent}")
