"""构建后运行 python scripts/test_nav_layout.py，需 Python Playwright 和 Chrome。"""
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright


UI = Path(__file__).resolve().parents[1] / "ui"
WIDTHS = (960, 1024, 1180, 1181, 1280, 1400, 1401, 1440, 1920)
CONTROLS = (
    ".brand", "#nav-host-badge", ".nav-center", "#nav-ops-toggle",
    "#nav-transfer-toggle", "#mcp-policy-btn", ".nav-more-wrap", "#window-controls",
)


class NavigationLayout(unittest.TestCase):
    """在真实浏览器中测量桌面顶栏，不需要 SSH 主机或工作台令牌。"""

    @classmethod
    def setUpClass(cls):
        """只加载构建后的 HTML 和 CSS，保留桌面窗口按钮。"""
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        browser = engine.chromium.launch(channel="chrome")
        cls.addClassCleanup(browser.close)
        cls.page = browser.new_page()
        cls.page.route("**/renderer.js", lambda route: route.abort())
        cls.page.goto((UI / "index.html").as_uri())
        cls.page.eval_on_selector("#nav-host-alias", "e => e.textContent = '预发布环境应用服务器'")
        cls.page.eval_on_selector("#nav-host-ip", "e => e.textContent = 'dev@192.0.2.100'")

    def positions(self):
        """记录可见按钮组的左右边界，避免只检查文档宽度漏掉遮挡。"""
        return self.page.evaluate("""selectors => selectors.map(s => {
            const {left, right} = document.querySelector(s).getBoundingClientRect();
            return [left, right];
        })""", CONTROLS)

    def test_logo(self):
        """SVG 应当真实可见。"""
        box = self.page.locator(".brand .mark").bounding_box()
        self.assertIsNotNone(box)
        self.assertGreater(min(box["width"], box["height"]), 0)

    def test_activity(self):
        """长主机 ID、短工具名和空闲状态下操作区都不应移动。"""
        for width in WIDTHS:
            self.page.set_viewport_size({"width": width, "height": 600})
            self.page.eval_on_selector("#ai-activity-pill", "e => e.classList.add('hidden')")
            idle = self.positions()
            for text in ("AI: [list_hosts]", "AI: [read_host_credentials] · 550e8400-e29b-41d4-a716-446655440000"):
                with self.subTest(width=width, activity=text):
                    self.page.eval_on_selector("#ai-activity-text", "(e,t) => e.textContent = t", text)
                    self.page.eval_on_selector("#ai-activity-pill", "e => e.classList.remove('hidden')")
                    active = self.positions()
                    self.assertLessEqual(active[-1][1], width)
                    self.assertEqual(active, idle)
                    self.assertGreater(self.page.locator("#ai-activity-text").bounding_box()["width"], 0)
                    self.assertTrue(all(a[1] <= b[0] for a, b in zip(active, active[1:])))

    def test_menus(self):
        """最小桌面窗口中两个右对齐浮层均须完整留在视口内。"""
        self.page.set_viewport_size({"width": min(WIDTHS), "height": 600})
        self.page.eval_on_selector("#ai-activity-text", "e => e.textContent = 'AI: [sftp_list] · ' + 'a'.repeat(36)")
        self.page.eval_on_selector("#ai-activity-pill", "e => e.classList.remove('hidden')")
        for menu in ("#nav-ops-menu", "#nav-transfer-panel"):
            with self.subTest(menu=menu):
                panel = self.page.locator(menu)
                panel.evaluate("e => e.classList.remove('hidden')")
                box = panel.bounding_box()
                panel.evaluate("e => e.classList.add('hidden')")
                self.assertGreaterEqual(box["x"], 0)
                self.assertLessEqual(box["x"] + box["width"], min(WIDTHS))


if __name__ == "__main__":
    unittest.main()
