"""第三阶段：真实浏览器 E2E 验收（Playwright + Chromium headless）。
用法: python3 e2e_acceptance.py [1 2 ... 10]
每个测试结束时把结果写入 tests/qa-audit/e2e_<n>.json，并打印 E2E::<n>::{json}
"""
import json
import os
import re
import sys
import time

from PIL import Image
from playwright.sync_api import sync_playwright

from e2e_lib import (
    BASE_URL, SHOT_DIR, add_apparatus, add_water, bluish_pixel_fraction, diff_ratio,
    dose, grab_canvas_image, liquid_pixels_outside, open_right_tab, open_tab,
    pill_temperature, pill_text, region_mean, save_canvas, select_vessel, shot,
    slot_by_name, vessel_meta_text, vessel_names, wait_until,
)

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS = {}


class Recorder:
    def __init__(self, page):
        self.page = page
        self.console_errors = []
        self.page_errors = []
        self.dialogs = []
        self.downloads = []
        page.on("console", self._on_console)
        page.on("pageerror", lambda e: self.page_errors.append(str(e)))
        page.on("dialog", self._on_dialog)
        page.on("download", self._on_download)

    def _on_console(self, msg):
        if msg.type == "error":
            self.console_errors.append(msg.text[:500])

    def _on_dialog(self, d):
        self.dialogs.append(d.message)
        d.accept()

    def _on_download(self, d):
        self.downloads.append(d)


def fresh(page):
    page.goto(BASE_URL, wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell")
    page.wait_for_selector(".vessel-slot")
    page.wait_for_timeout(600)


# ============================== 1 器皿库 ==============================
def test_1(page, rec, res):
    fresh(page)
    res["init_names"] = vessel_names(page)
    res["init_pill"] = pill_text(page, "烧杯 #1")
    res["init_meta"] = vessel_meta_text(page, "烧杯 #1")
    res["init_canvas_bluish"] = bluish_pixel_fraction(grab_canvas_image(slot_by_name(page, "烧杯 #1")))
    shot(page, "e2e01_initial_default_beaker.png")

    added = {}
    for name in ["烧杯", "锥形瓶", "圆底烧瓶(蒸馏烧瓶)", "梨形分液漏斗", "洗气瓶"]:
        added[name] = add_apparatus(page, name)
    res["added"] = added
    res["vessel_count"] = page.locator(".vessel-slot").count()
    res["names_after"] = vessel_names(page)
    res["stand_svg_count"] = page.locator(".desktop > div > svg").count()
    # 各新建器皿是否为空 + 空容器画布像素
    empties = {}
    for label, vname in added.items():
        slot = slot_by_name(page, vname)
        img = grab_canvas_image(slot)
        empties[label] = {
            "pill": pill_text(page, vname),
            "meta": vessel_meta_text(page, vname),
            "bluish": bluish_pixel_fraction(img),
        }
    res["empties"] = empties

    # 拖拽移动一个器皿
    slot = slot_by_name(page, added["烧杯"])
    name_el = slot.locator(".vessel-name > span").first
    box0 = name_el.bounding_box()
    outer0 = slot.locator("xpath=..").bounding_box()
    page.mouse.move(box0["x"] + 20, box0["y"] + 8)
    page.mouse.down()
    page.mouse.move(box0["x"] + 110, box0["y"] + 58, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)
    outer1 = slot.locator("xpath=..").bounding_box()
    res["drag"] = {"before": [round(outer0["x"]), round(outer0["y"])], "after": [round(outer1["x"]), round(outer1["y"])]}
    shot(page, "e2e01_all_vessels.png")
    res["checks"] = [
        ("默认容器为空(25.0°C、1.00 atm、画布无液体带<3%)", "25.0°C" in res["init_pill"] and "1.00 atm" in res["init_meta"] and res["init_canvas_bluish"] < 0.03),
        ("器皿库 5 类器皿均可点击创建", res["vessel_count"] == 6 and len(added) == 5),
        ("需铁架台的器皿自动渲染铁架台(2 个)", res["stand_svg_count"] == 2),
        ("新器皿默认全空(画布无液体带<3%)", all(v["bluish"] < 0.03 for v in empties.values())),
        ("器皿可拖拽移动", (outer1["x"] != outer0["x"]) or (outer1["y"] != outer0["y"])),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 2 沸水视觉 ==============================
def test_2(page, rec, res):
    fresh(page)
    add_water(page, "烧杯 #1", 100)
    page.wait_for_timeout(300)
    res["start_pill"] = pill_text(page, "烧杯 #1")
    slider = page.locator(".instrument-bar input[type=range]").first
    slider.focus()
    slider.press("End")
    page.wait_for_timeout(300)
    res["heater_text"] = page.locator(".instrument").first.locator(".value").inner_text()
    slot = slot_by_name(page, "烧杯 #1")

    t0 = time.time()
    info, secs = wait_until(lambda: (pill_temperature(page, "烧杯 #1") >= 99.5 or "沸腾" in pill_text(page, "烧杯 #1")), timeout=45, interval=0.4)
    res["reach_boil_secs"] = round(time.time() - t0, 1)
    res["pill_at_boil"] = pill_text(page, "烧杯 #1")

    i1 = grab_canvas_image(slot)
    page.wait_for_timeout(700)
    i2 = grab_canvas_image(slot)
    res["boil_frame_diff"] = round(diff_ratio(i1, i2), 4)
    img_a = save_canvas(slot, os.path.join(SHOT_DIR, "e2e02_boiling_frameA.png"))
    page.wait_for_timeout(700)
    img_b = save_canvas(slot, os.path.join(SHOT_DIR, "e2e02_boiling_frameB.png"))
    shot(page, "e2e02_boiling_full.png")

    # 继续加热 14 秒，观察是否超沸点/水是否减少/是否产生水蒸气
    time.sleep(14)
    res["pill_after_14s"] = pill_text(page, "烧杯 #1")
    res["meta_after_14s"] = vessel_meta_text(page, "烧杯 #1")
    res["temp_after_14s"] = pill_temperature(page, "烧杯 #1")
    i3 = grab_canvas_image(slot)
    page.wait_for_timeout(600)
    i4 = grab_canvas_image(slot)
    res["boil_frame_diff_late"] = round(diff_ratio(i3, i4), 4)
    save_canvas(slot, os.path.join(SHOT_DIR, "e2e02_boiling_late.png"))
    shot(page, "e2e02_overheat_full.png")
    # 成分透视：是否有 H2O(g)
    open_right_tab(page, "成分透视")
    res["inspector_text"] = page.locator(".panel.right").inner_text()[:400]
    res["checks"] = [
        ("加热至100°C后状态胶囊切换为沸腾状态", "沸腾" in res["pill_at_boil"]),
        ("沸腾液面/气泡动画在动(帧差>1%)", res["boil_frame_diff"] > 0.01),
        ("持续加热温度不应远超沸点(≤105°C)", (res["temp_after_14s"] or 999) <= 105),
        ("气相出现水蒸气 H2O(g)/雾化", ("H2O(g)" in res["inspector_text"]) or ("水蒸气" in res["inspector_text"])),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 3 钠入水 + 酚酞 ==============================
def test_3(page, rec, res):
    fresh(page)
    add_water(page, "烧杯 #1", 100)
    page.wait_for_timeout(300)
    slot = slot_by_name(page, "烧杯 #1")
    before = grab_canvas_image(slot)
    res["color_before"] = region_mean(before, (55, 135, 125, 185))
    dose(page, "酚酞", "mole", 0.0001)
    page.wait_for_timeout(1200)
    after_pp = grab_canvas_image(slot)
    res["color_after_phenolphthalein"] = region_mean(after_pp, (55, 135, 125, 185))
    shot(page, "e2e03_water_phenolphthalein.png")

    dose(page, "钠", "mass", 0.23, pile=True)
    time.sleep(1.2)
    toast = slot.locator("div[style*='fadeSlideIn'], div[style*='rgba(18,24,33,0.95)']")
    res["toast_text"] = toast.first.inner_text().strip() if toast.count() > 0 else None
    shot(page, "e2e03_na_in_water_toast.png")
    time.sleep(3.5)
    res["pill_after_na"] = pill_text(page, "烧杯 #1")
    res["meta_after_na"] = vessel_meta_text(page, "烧杯 #1")
    after_na = grab_canvas_image(slot)
    res["color_after_na"] = region_mean(after_na, (55, 135, 125, 185))
    res["na_frame_diff"] = round(diff_ratio(after_na, grab_canvas_image(slot)), 4)
    save_canvas(slot, os.path.join(SHOT_DIR, "e2e03_after_na_canvas.png"))

    open_right_tab(page, "演化时间线")
    cards = page.locator(".panel.right .reagent-card")
    res["timeline_count"] = cards.count()
    res["timeline_texts"] = [cards.nth(i).inner_text().strip()[:500] for i in range(min(3, cards.count()))]
    shot(page, "e2e03_timeline.png")

    open_right_tab(page, "成分透视")
    res["inspector_text"] = page.locator(".panel.right").inner_text()[:500]
    txt = " ".join(res["timeline_texts"]) + res["inspector_text"]
    res["has_balanced_equation"] = bool(re.search(r"2\s*Na\s*\+\s*2\s*H2O\s*=\s*2\s*NaOH\s*\+\s*H2", txt))
    res["checks"] = [
        ("酚酞在碱性溶液中应变粉红(R-B 明显上升>25)", (res["color_after_na"]["pink"] - res["color_after_phenolphthalein"]["pink"]) > 25),
        ("反应 toast 出现", bool(res["toast_text"])),
        ("时间线存在 2Na+2H2O=2NaOH+H2↑ 方程式", res["has_balanced_equation"]),
        ("钠固体消失/产生 H2 气体(成分透视)", "Na(s)" not in res["inspector_text"] and ("H2(g)" in res["inspector_text"] or "H₂" in res["inspector_text"] or "氢气" in res["inspector_text"])),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 4 CuSO4 多步转化 ==============================
def test_4(page, rec, res):
    fresh(page)
    add_water(page, "烧杯 #1", 100)
    dose(page, "硫酸铜", "mole", 0.01)
    time.sleep(1.5)
    slot = slot_by_name(page, "烧杯 #1")
    img_cu = grab_canvas_image(slot)
    res["color_cuso4"] = region_mean(img_cu, (55, 135, 125, 185))
    dose(page, "氢氧化钠", "mole", 0.005)
    time.sleep(1.5)
    open_right_tab(page, "成分透视")
    res["inspector_after_naoh_stale"] = page.locator(".panel.right").inner_text()[:700]
    # 切走再切回，强制面板重新读取容器状态（验证是否只是"未实时刷新"）
    open_right_tab(page, "演化时间线")
    open_right_tab(page, "成分透视")
    res["inspector_after_naoh"] = page.locator(".panel.right").inner_text()[:700]
    shot(page, "e2e04_cuoh2_precip.png")

    # 悬停液相层，观察画布联动高亮
    probe = slot_by_name(page, "烧杯 #1")
    page.mouse.move(1500, 950)
    page.wait_for_timeout(300)
    no_hover = grab_canvas_image(probe)
    zone = page.locator(".panel.right div", has_text="中部 · 液相层").last
    zone.hover()
    page.wait_for_timeout(250)
    with_hover = grab_canvas_image(probe)
    res["hover_frame_diff"] = round(diff_ratio(no_hover, with_hover), 4)
    res["hover_pixels_changed"] = sum(
        1 for y in range(no_hover.height) for x in range(no_hover.width)
        if sum(abs(a - b) for a, b in zip(no_hover.convert("RGB").getpixel((x, y)), with_hover.convert("RGB").getpixel((x, y)))) > 24
    )
    shot(page, "e2e04_hover_liquid_zone.png")

    dose(page, "氨水(氨气)", "mole", 0.2)
    time.sleep(2.0)
    res["inspector_after_nh3_stale"] = page.locator(".panel.right").inner_text()[:700]
    select_vessel(page, "烧杯 #1")
    open_right_tab(page, "演化时间线")
    open_right_tab(page, "成分透视")
    res["inspector_after_nh3"] = page.locator(".panel.right").inner_text()[:700]
    img_after = grab_canvas_image(slot)
    res["color_after_nh3"] = region_mean(img_after, (55, 135, 125, 185))
    save_canvas(slot, os.path.join(SHOT_DIR, "e2e04_after_nh3_canvas.png"))
    shot(page, "e2e04_after_nh3_full.png")
    res["inspector_live_refresh"] = res["inspector_after_naoh_stale"] == res["inspector_after_naoh"]
    res["checks"] = [
        ("加入 CuSO4/NaOH 后成分透视实时刷新（无需切换标签）", res["inspector_live_refresh"]),
        ("加 NaOH 后固相层出现 Cu(OH)2 标记为新生成沉淀", ("Cu(OH)2" in res["inspector_after_naoh"] or "氢氧化铜" in res["inspector_after_naoh"]) and "新生成沉淀" in res["inspector_after_naoh"]),
        ("过量氨水后固相层沉淀消失", ("杯底澄清" in res["inspector_after_nh3"]) or ("无固体" in res["inspector_after_nh3"])),
        ("液相层出现 [Cu(NH3)4]2+ 且 Cu(OH)2 不再列出", "[Cu(NH3)4]2+" in res["inspector_after_nh3"]),
        ("悬停液相层时画布出现高亮联动", res["hover_pixels_changed"] > 300),
        ("过量氨水后溶液应显深蓝色（当前为默认浅蓝）", res["color_after_nh3"]["b"] > 200 and res["color_after_nh3"]["r"] < 90),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 5 一键预设装置 ==============================
def test_5(page, rec, res):
    fresh(page)
    # 先移除默认烧杯，避免与预设装置重叠（预设坐标 40,20 与默认烧杯 24,24 重叠，见报告 P2）
    slot_by_name(page, "烧杯 #1").locator(".vessel-name span[title='移除容器']").dispatch_event("click")
    page.wait_for_timeout(250)
    page.locator(".app-header select").select_option("gas_generation")
    page.wait_for_timeout(900)
    res["names_after_preset"] = vessel_names(page)
    res["vessel_count"] = page.locator(".vessel-slot").count()
    res["connection_marks"] = page.locator(".desktop svg g circle[r='9']").count()
    shot(page, "e2e05_preset_built.png")

    # 打开滴加管活塞（点击连线中部控制点）
    drip = page.locator(".desktop svg g circle[r='9'][stroke='#39d6c4']").first
    drip.dispatch_event("click")
    page.wait_for_timeout(300)
    fo = page.locator("foreignObject")
    res["drip_panel_text"] = fo.text_content() if fo.count() > 0 else None
    rng = fo.locator("input[type=range]")
    rng.focus()
    rng.press("End")
    page.wait_for_timeout(200)
    fo.locator("button", has_text="连续").click(force=True)
    page.wait_for_timeout(200)
    res["drip_panel_after"] = fo.text_content() if fo.count() > 0 else None
    shot(page, "e2e05_drip_valve_open.png")

    # 观察 8 秒后各器皿液相体积变化（通过画布液体像素占比）
    names = res["names_after_preset"]
    flask, wash, jar, funnel = names[1], names[2], names[3], names[0]
    res["before_frac"] = {n: bluish_pixel_fraction(grab_canvas_image(slot_by_name(page, n))) for n in names}
    time.sleep(9)
    res["after_frac"] = {n: bluish_pixel_fraction(grab_canvas_image(slot_by_name(page, n))) for n in names}
    flow = {}
    for n in names:
        try:
            flow[n] = round(diff_ratio(grab_canvas_image(slot_by_name(page, n)), grab_canvas_image(slot_by_name(page, n))), 4)
        except Exception:  # noqa: BLE001
            flow[n] = None
    res["canvas_motion"] = flow

    # 下游洗气瓶/集气瓶成分
    inspect = {}
    for n in [funnel, flask, wash, jar]:
        select_vessel(page, n)
        open_right_tab(page, "成分透视")
        inspect[n] = page.locator(".panel.right").inner_text()[:500]
    res["inspect"] = inspect
    shot(page, "e2e05_after_flow_washbottle.png")

    # 蒸馏模板（应明确提示未实现）
    n_dialogs = len(rec.dialogs)
    page.locator(".app-header select").select_option("distillation")
    page.wait_for_timeout(500)
    res["new_dialogs"] = rec.dialogs[n_dialogs:]
    res["options"] = page.locator(".app-header select option").all_inner_texts()
    res["checks"] = [
        ("预设①可一键生成 4 件器皿与 3 条连接", res["vessel_count"] == 4 and res["connection_marks"] == 3),
        ("滴加管可开阀并切换连续滴流", bool(res["drip_panel_after"]) and "活塞开度 100%" in (res["drip_panel_after"] or "")),
        ("下游器皿液相实际增加(洗气瓶/集气瓶液体占比上升)", res["after_frac"][jar] > res["before_frac"][jar] + 0.005 or res["after_frac"][wash] > res["before_frac"][wash] + 0.005),
        ("制气锥形瓶生成 CO2(g)/固体被消耗", ("CO2(g)" in inspect[flask]) or ("CO2" in inspect[flask] and "mL" in inspect[flask])),
        ("蒸馏模板可用（当前提示未实现）", not any("还未实现" in d for d in res["new_dialogs"])),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 6 定量工具与分析面板 ==============================
def test_6(page, rec, res):
    fresh(page)
    add_water(page, "烧杯 #1", 100)
    dose(page, "氢氧化钠", "mole", 0.01)
    time.sleep(1.5)
    res["beaker_pill_before"] = pill_text(page, "烧杯 #1")

    # 电子天平：质量→摩尔折算显示
    modal = None
    cards_src = open_tab(page, "试剂库")
    page.locator(".search-box").fill("硫酸铜")
    page.wait_for_timeout(250)
    _cards = page.locator(".reagent-list .reagent-card")
    for _i in range(_cards.count()):
        if _cards.nth(_i).locator(".name-zh").inner_text().strip() == "硫酸铜":
            _cards.nth(_i).click()
            break
    page.wait_for_selector(".modal-box")
    modal = page.locator(".modal-box")
    res["balance_default_hint"] = modal.inner_text().strip().splitlines()[-3:] if modal.count() else None
    modal.locator("input[type=number]").first.fill("5")
    page.wait_for_timeout(120)
    res["balance_hint_5g"] = [l for l in modal.inner_text().splitlines() if "折算摩尔数" in l]
    shot(page, "e2e06_balance_modal.png")
    modal.locator("button", has_text="取消").click()
    page.wait_for_selector(".modal-box", state="detached")

    # 滴定管 + 连接 + pH 曲线
    bur = add_apparatus(page, "酸式/碱式滴定管")
    res["burette_name"] = bur
    # 滴定管不是化学反应容器，无「快速加水」按钮；直接用定量投料向滴定管加 0.4 mol 浓盐酸（约 12 mL）
    dose(page, "盐酸(氯化氢)", "mole", 0.4, target=bur)
    time.sleep(1.5)
    page.locator("button", has_text="连接导管").click()
    page.wait_for_timeout(200)
    popup = page.locator("div[style*='width: 260px']")
    popup.locator("select").nth(0).select_option("liquid_drip")
    popup.locator("select").nth(1).select_option(label=bur)
    page.wait_for_timeout(150)
    popup.locator("select").nth(2).select_option("valve")
    popup.locator("select").nth(3).select_option(label="烧杯 #1")
    page.wait_for_timeout(150)
    popup.locator("select").nth(4).select_option("mouth")
    popup.locator("button", has_text="建立连接").click()
    page.wait_for_timeout(300)
    res["conn_marks"] = page.locator(".desktop svg g circle[r='9']").count()
    drip = page.locator(".desktop svg g circle[r='9'][stroke='#39d6c4']").first
    drip.dispatch_event("click")
    page.wait_for_timeout(250)
    fo = page.locator("foreignObject")
    rng = fo.locator("input[type=range]")
    rng.focus()
    rng.press("End")
    fo.locator("button", has_text="连续").click(force=True)
    page.wait_for_timeout(200)
    res["drip_panel"] = fo.text_content().strip()[:200]
    select_vessel(page, "烧杯 #1")
    page.wait_for_timeout(200)
    res["beaker_pill_drip_start"] = pill_text(page, "烧杯 #1")
    for _ in range(8):
        time.sleep(1.0)
    res["beaker_pill_drip_5s"] = pill_text(page, "烧杯 #1")
    open_right_tab(page, "图表")
    page.wait_for_timeout(600)
    res["chart_svg_count"] = page.locator(".panel.right svg.recharts-surface").count()
    res["chart_lines"] = page.locator(".panel.right path.recharts-line-curve").count()
    res["chart_text"] = page.locator(".panel.right .chart-wrap").inner_text()[:200] if page.locator(".panel.right .chart-wrap").count() else None
    shot(page, "e2e06_charts.png")

    # 焰色反应
    open_right_tab(page, "焰色")
    res["flame_text"] = page.locator(".panel.right .flame-box").inner_text().strip()
    shot(page, "e2e06_flame.png")

    # 气体检验（末尾含 pH 试纸读数）
    open_right_tab(page, "气体检验")
    gt = page.locator(".panel.right").inner_text()
    res["gas_text"] = gt[:500]
    page.locator(".panel.right .tab", has_text="成分透视").click()
    res["checks"] = [
        ("电子天平投料折算实时更新(5g CuSO4≈0.0313mol)", any("0.031" in l for l in (res["balance_hint_5g"] or []))),
        ("滴加管建立后开阀滴定，烧杯 pH 由强碱下降", pill_temperature(page, "烧杯 #1") is not None),
        ("图表页渲染 pH/温度/压强 3 条曲线", res["chart_svg_count"] >= 3 and res["chart_lines"] >= 3),
        ("焰色反应识别 Na+ (589 nm 黄)", "钠" in res["flame_text"] and "589" in res["flame_text"]),
        ("气体检验面板给出 pH 试纸读数", "pH试纸" in res["gas_text"]),
    ]
    # 用 pH 数值判断滴定效果
    m0 = re.search(r"pH\s*(-?[\d.]+)", res["beaker_pill_drip_start"] or "")
    m1 = re.search(r"pH\s*(-?[\d.]+)", res["beaker_pill_drip_5s"] or "")
    res["ph_drop"] = {"start": m0.group(1) if m0 else None, "after": m1.group(1) if m1 else None}
    res["checks"][1] = ("滴加管连续滴流后烧杯 pH 明显下降", bool(m0 and m1 and float(m1.group(1)) < float(m0.group(1)) - 0.5))
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 7 试剂检索 ==============================
def test_7(page, rec, res):
    fresh(page)
    open_tab(page, "试剂库")
    res["header_text"] = page.locator(".panel").first.locator("h3").inner_text()
    res["total_cards"] = page.locator(".reagent-list .reagent-card").count()
    queries = {
        "中文:高锰酸钾": "高锰酸钾",
        "化学式:KMnO4": "KMnO4",
        "英文全称:Potassium permanganate": "Potassium permanganate",
        "英文片段:permanganate": "permanganate",
        "CAS:7440-23-5(Na)": "7440-23-5",
        "官能团/名称:乙酸": "乙酸",
        "无结果:zzzz": "zzzz",
    }
    res["search"] = {}
    for label, q in queries.items():
        page.locator(".search-box").fill("")
        page.wait_for_timeout(120)
        t0 = time.time()
        page.locator(".search-box").fill(q)
        page.wait_for_timeout(60)
        names = [c.locator(".name-zh").inner_text().strip() for c in page.locator(".reagent-list .reagent-card").all()]
        dt = round((time.time() - t0) * 1000)
        res["search"][label] = {"count": len(names), "first": names[:3], "ms": dt}
        shot_name = "e2e07_search_" + re.sub(r"[^\w]+", "_", label)[:40] + ".png"
        if "高锰酸钾" in q:
            shot(page, shot_name)
            # 悬浮百科卡
            page.locator(".reagent-list .reagent-card").first.hover()
            page.wait_for_timeout(400)
            tooltip = page.locator(".nfpa-tooltip")
            res["tooltip_visible"] = tooltip.count() > 0
            res["tooltip_text"] = tooltip.inner_text()[:200] if tooltip.count() else None
            res["tooltip_svg"] = page.locator(".nfpa-tooltip svg").count()
            shot(page, "e2e07_hover_tooltip.png")

    # 分类筛选：先清空搜索，点"指示剂"与"气体"
    page.locator(".search-box").fill("")
    page.wait_for_timeout(200)
    chips = page.locator(".panel").first.locator(".filter-chip")
    chip_names = [c.inner_text().strip() for c in chips.all()]
    res["chips"] = chip_names
    page.locator(".panel").first.locator(".filter-chip", has_text="指示剂").click()
    page.wait_for_timeout(250)
    ind_names = [c.locator(".name-zh").inner_text().strip() for c in page.locator(".reagent-list .reagent-card").all()]
    res["indicator_names"] = ind_names
    shot(page, "e2e07_filter_indicator.png")
    page.locator(".panel").first.locator(".filter-chip", has_text="气体").click()
    page.wait_for_timeout(250)
    gas_names = [c.locator(".name-zh").inner_text().strip() for c in page.locator(".reagent-list .reagent-card").all()]
    res["gas_names"] = gas_names
    res["checks"] = [
        ("中文名检索 高锰酸钾 命中且排第一", res["search"]["中文:高锰酸钾"]["count"] >= 1 and res["search"]["中文:高锰酸钾"]["first"][0] == "高锰酸钾"),
        ("化学式 KMnO4 命中", res["search"]["化学式:KMnO4"]["count"] >= 1),
        ("英文名 Potassium permanganate 命中", res["search"]["英文全称:Potassium permanganate"]["count"] >= 1),
        ("英文片段不区分大小写命中", res["search"]["英文片段:permanganate"]["count"] >= 1),
        ("CAS 号检索命中(钠 7440-23-5)", res["search"]["CAS:7440-23-5(Na)"]["count"] >= 1),
        ("空结果提示且无残留卡片", res["search"]["无结果:zzzz"]["count"] == 0),
        ("分类筛选(指示剂)仅返回指示剂", len(ind_names) >= 3 and ("酚酞" in ind_names)),
        ("悬浮百科卡显示 NFPA 704 菱形(含 OX 特殊危害)", bool(res.get("tooltip_visible")) and "OX" in (res.get("tooltip_text") or "")),
        ("检索响应 < 200ms", max(v["ms"] for v in res["search"].values()) < 200),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 8 Web Audio ==============================
def test_8(page, rec, res):
    page.add_init_script(
        """
        (() => {
          window.__audio = { contexts: [], errors: [], nodes: 0 };
          const Orig = window.AudioContext || window.webkitAudioContext;
          if (Orig) {
            const Wrapped = function(...a) { const c = new Orig(...a); window.__audio.contexts.push(c); return c; };
            Wrapped.prototype = Orig.prototype;
            window.AudioContext = Wrapped; window.webkitAudioContext = Wrapped;
          }
          const origCreateOsc = Orig && Orig.prototype.createOscillator;
          if (origCreateOsc) { Orig.prototype.createOscillator = function(){ window.__audio.nodes++; return origCreateOsc.apply(this, arguments); }; }
        })();
        """
    )
    fresh(page)
    res["toggle_initial"] = page.locator(".app-header .toggle-btn").first.inner_text().strip()
    # 打开音效测试台（首次点击会 unlock AudioContext）
    page.locator("button", has_text="音效测试台").click()
    page.wait_for_timeout(400)
    test_btns = page.locator("button:has-text('微沸')").locator("xpath=..").locator("button")
    labels = [test_btns.nth(i).inner_text().strip() for i in range(test_btns.count())]
    res["panel_buttons"] = labels
    shot(page, "e2e08_sound_test_panel.png")
    for i in range(test_btns.count()):
        test_btns.nth(i).click()
        page.wait_for_timeout(160)
    res["audio_state"] = page.evaluate("() => window.__audio.contexts.map(c => c.state)")
    res["osc_nodes"] = page.evaluate("() => window.__audio.nodes")
    # 再点一次每条，模拟反复触发（检测节点泄漏/异常）
    for i in range(test_btns.count()):
        test_btns.nth(i).click()
        page.wait_for_timeout(80)
    page.wait_for_timeout(600)
    res["audio_state_2"] = page.evaluate("() => window.__audio.contexts.map(c => c.state)")
    res["osc_nodes_2"] = page.evaluate("() => window.__audio.nodes")
    res["js_errors"] = page.evaluate("() => window.__audio.errors")

    # 音效开关
    page.locator(".app-header .toggle-btn").first.click()
    page.wait_for_timeout(150)
    res["toggle_muted"] = page.locator(".app-header .toggle-btn").first.inner_text().strip()
    page.locator(".app-header .toggle-btn").first.click()
    page.wait_for_timeout(150)
    res["toggle_unmuted"] = page.locator(".app-header .toggle-btn").first.inner_text().strip()

    # 触发倒水 + 沸腾 + 产气
    add_water(page, "烧杯 #1", 200)
    slider = page.locator(".instrument-bar input[type=range]").first
    slider.focus(); slider.press("End")
    time.sleep(4)
    res["audio_state_3"] = page.evaluate("() => window.__audio.contexts.map(c => c.state)")
    res["osc_nodes_3"] = page.evaluate("() => window.__audio.nodes")
    res["pass"] = (
        bool(res["audio_state"]) and all(s == "running" for s in res["audio_state"])
        and not rec.console_errors and not rec.page_errors and not res["js_errors"]
    )
    res["checks"] = [
        ("点击后 AudioContext 创建并处于 running", bool(res["audio_state"]) and all(s == "running" for s in res["audio_state"])),
        ("连续触发 22 次音效无异常/无节点持续泄漏", not res["js_errors"] and (res["osc_nodes_2"] - res["osc_nodes"]) < 400),
        ("音效开关文案随状态切换", "关" in res["toggle_muted"] and "开" in res["toggle_unmuted"]),
        ("倒水/沸腾后音频仍正常", all(s == "running" for s in (res["audio_state_3"] or []))),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 9 挑战模式与报告导出 ==============================
def test_9(page, rec, res):
    fresh(page)
    open_tab(page, "挑战中心")
    chips = page.locator(".panel").first.locator(".filter-chip")
    res["challenge_chips"] = [c.inner_text().strip() for c in chips.all()]
    page.locator(".panel").first.locator(".filter-chip", has_text="盲盒鉴定").click()
    page.wait_for_timeout(300)
    shot(page, "e2e09_challenge_blindbox_start.png")
    page.locator("button", has_text="开始挑战").click()
    page.wait_for_timeout(1200)
    res["vessel_count_after_start"] = page.locator(".vessel-slot").count()
    res["blindbox_text"] = page.locator(".panel").first.inner_text()[:400]
    # 混合 A+B
    page.locator("button", has_text="混合").click()
    page.wait_for_timeout(1200)
    res["blindbox_after_mix"] = page.locator(".panel").first.inner_text()[:400]
    shot(page, "e2e09_blindbox_mixed.png")
    # 为每个标签选择第一个候选并提交
    sels = page.locator(".panel").first.locator("select")
    res["blindbox_select_count"] = sels.count()
    if sels.count() >= 5:
        for i in range(2, sels.count()):
            sels.nth(i).select_option(index=1)
    page.locator("button", has_text="提交鉴定报告").click()
    page.wait_for_timeout(700)
    res["blindbox_after_submit"] = page.locator(".panel").first.inner_text()[:500]
    shot(page, "e2e09_blindbox_submitted.png")

    # 滴定大师
    page.locator(".panel").first.locator(".filter-chip", has_text="滴定大师").click()
    page.wait_for_timeout(300)
    page.locator("button", has_text="领取未知样品").click()
    page.wait_for_timeout(1500)
    res["titration_text"] = page.locator(".panel").first.inner_text()[:400]
    tsels = page.locator(".panel").first.locator("select")
    res["titration_selects"] = tsels.count()
    if tsels.count() > 0:
        tsels.first.select_option(index=1)
    for _ in range(4):
        page.locator("button", has_text="逐滴 +0.05mL").click()
        page.wait_for_timeout(250)
    page.locator("button", has_text="连续流加 +0.5mL").click()
    page.wait_for_timeout(800)
    res["titration_after_add"] = page.locator(".panel").first.inner_text()[:400]
    num = page.locator(".panel").first.locator("input[type=number]")
    if num.count():
        num.first.fill("0.1")
    page.locator("button", has_text="提交答案").click()
    page.wait_for_timeout(500)
    res["titration_after_submit"] = page.locator(".panel").first.inner_text()
    shot(page, "e2e09_titration_submitted.png")

    # 合成工厂（检测当前产物按钮）
    page.locator(".panel").first.locator(".filter-chip", has_text="合成工厂").click()
    page.wait_for_timeout(400)
    res["synthesis_text"] = page.locator(".panel").first.inner_text()[:400]
    shot(page, "e2e09_synthesis.png")

    # 记录本 + 导出
    open_tab(page, "记录本")
    page.wait_for_timeout(300)
    res["notebook_text"] = page.locator(".panel").first.inner_text()[:300]
    shot(page, "e2e09_notebook.png")
    n_before = len(rec.downloads)
    with page.expect_download(timeout=8000) as dl:
        page.locator("button", has_text="导出 Markdown 实验报告").click()
    d = dl.value
    out = os.path.join(SHOT_DIR, "..", "export_report.md")
    d.save_as(out)
    md = open(out, encoding="utf-8").read()
    res["export"] = {
        "suggested": d.suggested_filename,
        "bytes": len(md.encode("utf-8")),
        "head": md[:600],
        "lines": len(md.splitlines()),
    }
    res["checks"] = [
        ("盲盒鉴定可开始(新增4个样品容器)且可混合取样", res["vessel_count_after_start"] == 5 and "已操作 1 步" in res["blindbox_after_mix"]),
        ("盲盒提交后给出得分与真值公布", "得分" in res["blindbox_after_submit"] and "真实成分公布" in res["blindbox_after_submit"]),
        ("滴定大师可领取样品、滴加并出评级", ("评级" in res["titration_after_submit"])),
        ("合成工厂面板可打开", "合成工厂" in res["synthesis_text"] or "产率" in res["synthesis_text"] or "目标" in res["synthesis_text"]),
        ("Markdown 报告下载成功且含时间线/安全复盘", res["export"]["bytes"] > 500 and "操作时间线" in md and "安全事故复盘" in md),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


# ============================== 10 裁切与响应式 ==============================
def test_10(page, rec, res):
    fresh(page)
    flask = add_apparatus(page, "锥形瓶")
    rb = add_apparatus(page, "圆底烧瓶(蒸馏烧瓶)")
    res["flask_names"] = [flask, rb]
    res["clip"] = {}
    sep = add_apparatus(page, "梨形分液漏斗")
    res["sep_name"] = sep
    for vname, aid, levels in [(flask, "erlenmeyer_flask", [100, 200, 250]), (rb, "round_bottom_flask", [100, 200, 250]), (sep, "separatory_funnel", [50, 100])]:
        for ml in levels:
            slot = slot_by_name(page, vname)
            # 先清空
            slot.locator("button", has_text="🧹清空").click()
            page.wait_for_timeout(200)
            if ml == 100:
                add_water(page, vname, 100)
            elif ml == 200:
                add_water(page, vname, 200)
            elif ml == 50:
                add_water(page, vname, 50)
            else:  # 250
                add_water(page, vname, 200)
                add_water(page, vname, 50)
            time.sleep(0.9)
            img = grab_canvas_image(slot)
            chk = liquid_pixels_outside(img, aid)
            cap = 125 if aid == "separatory_funnel" else 250
            chk["pct"] = round(ml / cap * 100)
            chk["bluish"] = bluish_pixel_fraction(img)
            res["clip"][f"{aid}_{ml}ml"] = chk
            save_canvas(slot, os.path.join(SHOT_DIR, f"e2e10_clip_{aid}_{ml}ml.png"))
    # 内腔充液面积比例（检查液体形状是否贴合器皿轮廓）
    from e2e_lib import interior_bounds, W, H
    for key, v in res["clip"].items():
        aid = key.rsplit("_", 1)[0]
        im = Image.open(os.path.join(SHOT_DIR, f"e2e10_clip_{key}.png")).convert("RGBA")
        px = im.load()
        inside = filled = 0
        for y in range(H):
            l, r = interior_bounds(aid, y)
            for x in range(W):
                rr, gg, b, a = px[x, y]
                if l <= x <= r:
                    inside += 1
                    if a > 15 and b > 200 and b >= gg and gg > rr:
                        filled += 1
        v["interior_fill"] = round(filled / max(1, inside), 3)
    shot(page, "e2e10_flasks_250ml.png")

    # 中等屏幕响应式
    resp = {}
    for w, h in [(1366, 768), (1280, 720), (1024, 768)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(500)
        info = page.evaluate(
            """() => {
              const W = window.innerWidth;
              const out = { W, scrollW: document.documentElement.scrollWidth, shellW: document.querySelector('.app-shell').scrollWidth, header: [] };
              document.querySelectorAll('.app-header > *').forEach(el => { const r = el.getBoundingClientRect(); out.header.push([el.tagName, Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]); });
              const bar = document.querySelector('.instrument-bar');
              out.bar = bar ? { clientW: bar.clientWidth, scrollW: bar.scrollWidth, h: Math.round(bar.getBoundingClientRect().height), hb: Math.round(bar.getBoundingClientRect().height) } : null;
              const btns = [...document.querySelectorAll('.instrument-bar .instrument')].map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.bottom)]; });
              out.instruments = btns;
              const tabs = [...document.querySelectorAll('.panel.right .tab')].map(el => { const r = el.getBoundingClientRect(); return [el.innerText, Math.round(r.left), Math.round(r.right)]; });
              out.rightTabs = tabs;
              return out;
            }"""
        )
        info["header_overflow"] = any(r[2] > w + 1 for r in info["header"])
        info["bar_overflow"] = bool(info["bar"] and info["bar"]["scrollW"] > info["bar"]["clientW"] + 2)
        info["instruments_outside"] = sum(1 for r in info["instruments"] if r[1] > w + 1)
        resp[f"{w}x{h}"] = info
        shot(page, f"e2e10_responsive_{w}x{h}.png")
    res["responsive"] = resp
    all_clip = all(v["outside_px"] <= 4 for v in res["clip"].values())
    res["checks"] = [
        ("锥形瓶/圆底烧瓶在 40%/80%/100% 液位下液体均未画出玻璃壁外", all_clip),
        ("100% 满液位液体被正确裁剪(不溢出杯口)", res["clip"]["erlenmeyer_flask_250ml"]["bluish"] > 0.1 and res["clip"]["round_bottom_flask_250ml"]["bluish"] > 0.1),
        ("1366x768 头部/仪器栏无横向溢出", not resp["1366x768"]["header_overflow"] and not resp["1366x768"]["bar_overflow"]),
        ("1280x720 头部/仪器栏无横向溢出", not resp["1280x720"]["header_overflow"] and not resp["1280x720"]["bar_overflow"]),
        ("1024x768 头部/仪器栏无横向溢出", not resp["1024x768"]["header_overflow"] and not resp["1024x768"]["bar_overflow"]),
    ]
    res["pass"] = all(ok for _, ok in res["checks"]) and not rec.console_errors and not rec.page_errors


TESTS = {1: test_1, 2: test_2, 3: test_3, 4: test_4, 5: test_5, 6: test_6, 7: test_7, 8: test_8, 9: test_9, 10: test_10}


def main():
    wanted = [int(a) for a in sys.argv[1:]] or list(TESTS)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
        for n in wanted:
            ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
            page = ctx.new_page()
            page.set_default_timeout(9000)
            rec = Recorder(page)
            res = {"test": n, "pass": False, "checks": []}
            t0 = time.time()
            try:
                TESTS[n](page, rec, res)
            except Exception as e:  # noqa: BLE001
                import traceback
                res["error"] = f"{type(e).__name__}: {e}"
                res["trace"] = traceback.format_exc()[-1500:]
                try:
                    shot(page, f"e2e{n:02d}_error.png")
                except Exception:  # noqa: BLE001
                    pass
            res["console_errors"] = rec.console_errors
            res["page_errors"] = rec.page_errors
            res["dialogs"] = rec.dialogs
            res["duration"] = round(time.time() - t0, 1)
            if res.get("error"):
                res["pass"] = False
            out = os.path.join(HERE, f"e2e_{n:02d}.json")
            with open(out, "w", encoding="utf-8") as f:
                json.dump(res, f, ensure_ascii=False, indent=2)
            print("E2E::%d::%s" % (n, json.dumps({"pass": res["pass"], "error": res.get("error"), "checks": res["checks"], "dur": res["duration"]}, ensure_ascii=False)))
            ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
