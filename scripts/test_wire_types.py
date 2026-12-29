"""核对工作台实际序列化的字段名、可省略性和空值。"""
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]
STRUCTS = {
    "types": ["PublicHost", "HostGroup", "AppSettings", "TunnelRule", "Snippet"],
    "hub": ["ConnectInfo"],
    "sftp": ["SftpEntry"],
}


def rust_shape(module, name):
    """依据 serde 字段属性区分缺字段和显式 null。"""
    source = (ROOT / "rust/src" / f"{module}.rs").read_text(encoding="utf8")
    body = source.split("pub struct " + name + " {", 1)[1].split("\n}", 1)[0]
    fields = {}
    for attrs, field, ty in re.findall(r'(?:#\[serde\((.*?)\)\]\s*)?pub (\w+): ([^,]+),', body):
        alias = re.search(r'rename = "(\w+)"', attrs)
        optional = "skip_serializing_if" in attrs
        fields[alias[1] if alias else field] = (optional, ty.startswith("Option<") and not optional)
    if name == "AppSettings":
        # 工作台返回时动态追加，存盘和直接 MCP 读取时不包含。
        fields["effectiveDownloadDir"] = (True, False)
    return fields


class WireFields(unittest.TestCase):
    def test_wire_fields(self):
        """变更公开响应时同时更新其 TypeScript 声明。"""
        source = (ROOT / "src/shared/types.ts").read_text(encoding="utf8")
        for module, names in STRUCTS.items():
            for name in names:
                with self.subTest(name=name):
                    interface = "CommandSnippet" if name == "Snippet" else name
                    body = source.split("export interface " + interface + " {", 1)[1].split("\n}", 1)[0]
                    fields = {key: (bool(opt), "null" in ty)
                              for key, opt, ty in re.findall(r"(\w+)(\??): ([^;]+);", body)}
                    expected = rust_shape(module, name)
                    self.assertTrue(expected)
                    self.assertEqual(fields, expected)
