"""先构建 UI 和 release 版 tianshell，再用 Python Playwright 与 Chrome 运行此文件。"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "target/release" / ("tianshell.exe" if os.name == "nt" else "tianshell")


class FontAndOps(unittest.TestCase):
    """使用独立数据目录和随机端口，避免访问日常工作台。"""

    @classmethod
    def setUpClass(cls):
        """启动真实服务和浏览器，测试结束后先停服务再释放临时目录。"""
        home = tempfile.TemporaryDirectory()
        cls.addClassCleanup(home.cleanup)
        app = subprocess.Popen(
            [APP, "--serve", "--no-open", "--port", "0"],
            env=dict(os.environ, TIANSHELL_HOME=home.name, TIANSHELL_UI=str(ROOT / "ui")),
        )
        cls.addClassCleanup(app.wait, timeout=10)
        cls.addClassCleanup(app.terminate)
        runtime = Path(home.name) / "runtime.json"
        deadline = time.monotonic() + 15
        while not runtime.is_file():
            if app.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("测试服务未就绪，请检查构建产物和运行依赖")
            time.sleep(0.05)
        config = json.loads(runtime.read_text(encoding="utf8"))
        if config["pid"] != app.pid:
            raise RuntimeError("测试进程不匹配，请检查隔离目录")
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        browser = engine.chromium.launch(channel="chrome")
        cls.addClassCleanup(browser.close)
        url = f"http://127.0.0.1:{config['port']}"
        cls.url = url + "/?token=" + config["token"]
        cls.api = engine.request.new_context(
            base_url=url, extra_http_headers={"x-tianshell-token": config["token"]},
            fail_on_status_code=True,
        )
        cls.addClassCleanup(cls.api.dispose)
        cls.browser = browser

    def setUp(self):
        """每个场景使用新页面，清除先前的搜索和选中状态。"""
        self.page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(self.page.close)
        self.page.set_default_timeout(6000)

    def settings(self):
        """从更多菜单打开设置。"""
        self.page.click("#nav-more")
        self.page.click("#open-settings")
        self.page.wait_for_selector("#settings-dialog")

    def load_file_panel(self):
        """向隔离页面加载可单独观测的文件面板模块。"""
        self.page.goto(self.url)
        source = subprocess.check_output([
            "node", "-e", "process.stdout.write(require('esbuild').buildSync({"
            "entryPoints:['src/renderer/sftp-panel.ts'], bundle:true, write:false,"
            "format:'iife',globalName:'FilePanel'}).outputFiles[0].text)"
        ], cwd=ROOT).decode("utf-8")
        self.page.add_script_tag(content=source)

    def test_filter_coalesces_burst(self):
        """模拟连续键入，最后一次输入只触发一轮过滤。"""
        self.load_file_panel()
        updates = self.page.evaluate("""async () => {
            const panel = new FilePanel.SftpController({getActiveSshId: () => null});
            const seen = [];
            panel.applyFilter = () => seen.push(panel.filterQuery);
            const field = document.getElementById('sftp-filter');
            for (const value of ['l', 'lo', 'log']) {
                field.value = value;
                field.dispatchEvent(new Event('input'));
            }
            await new Promise(resolve => setTimeout(resolve, 200));
            return seen;
        }""")
        self.assertEqual(updates, ["log"])

    def test_unreadable_link_permissions(self):
        """对不存在的会话发真实 stat 请求，确认失败后不提示提交链接权限。"""
        self.load_file_panel()
        result = self.page.evaluate("""async () => {
            const controller = Object.create(FilePanel.SftpController.prototype);
            const state = {prompted:false, message:''};
            controller.deps = {
                getActiveSshId: () => 'missing-session',
                promptText: () => {state.prompted = true},
                toast: message => {state.message = message}
            };
            await controller.chmodItem({path:'/missing', kind:'symlink', mode:511});
            return state;
        }""")
        self.assertFalse(result["prompted"])
        self.assertIn("权限", result["message"])

    def test_file_view_without_session(self):
        """没有 SSH 会话时，切换视图不能恢复过期的文件操作。"""
        page = self.page
        page.goto(self.url)
        for _ in range(2):
            page.click("#nav-btn-sftp")
            expect(page.locator("#view-sftp")).to_be_visible()
            expect(page.locator("#sftp-filter")).to_be_disabled()
            expect(page.locator("#sftp-body tr[data-path]")).to_have_count(0)
            page.click('[aria-controls="view-terminal"]')

    def test_cancel_font(self):
        """取消字体修改后，另存字号不得写入废弃草稿。"""
        page = self.page
        page.goto(self.url)
        self.settings()
        page.fill("#set-font-family", "Consolas")
        page.click("#cancel-settings")
        self.settings()
        reopened = page.input_value("#set-font-family")
        page.fill("#set-font", "15")
        page.click("#settings-dialog button[type=submit]")
        page.wait_for_selector("#settings-dialog", state="hidden")
        saved = self.api.get("/api/settings").json()["data"]
        self.assertEqual((reopened, saved["fontFamily"], saved["fontSize"]), ("", "", 15))

    def test_category_all(self):
        """自建 all 分类只显示自己的命令，新增命令沿用当前分类。"""
        self.api.post("/api/snippets", data=dict(name="only", category="all", command="pwd"))
        page = self.page
        page.goto(self.url)
        page.click("#nav-ops-toggle")
        page.get_by_role("tab", name="all", exact=True).click()
        expect(page.locator(".ops-cat-chip.active")).to_have_count(1)
        expect(page.locator("#quick-ops-list .quick-chip")).to_have_count(1)
        page.click("#add-snippet")
        expect(page.locator("#snip-cat")).to_have_value("all")

    def test_many_categories(self):
        """分类溢出时仍可滚动到末项，命令和新增按钮均可点击。"""
        for i in range(50):
            self.api.post("/api/snippets", data=dict(
                name=f"operation-{i}", category=f"integration-group-{i}", command="pwd",
            ))
        page = self.page
        page.goto(self.url)
        page.click("#nav-ops-toggle")
        last = page.get_by_role("tab", name="integration-group-49", exact=True)
        last.wait_for(state="attached")
        rows = page.locator("#quick-ops-list")
        self.assertGreater(rows.evaluate("e => e.clientHeight"), 0)
        page.locator("#quick-ops-list .quick-chip").first.click(trial=True)
        last.click()
        expect(rows.locator(".quick-chip")).to_have_count(1)
        expect(rows).to_contain_text("operation-49")
        page.locator("#add-snippet").click(trial=True)


if __name__ == "__main__":
    unittest.main()
