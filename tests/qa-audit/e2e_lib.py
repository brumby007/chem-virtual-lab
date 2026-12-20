"""QA E2E 公共辅助函数：所有操作均通过真实 UI 完成（点击/输入/拖拽），不直接改 store。"""
import base64
import io
import math
import os
import time

from PIL import Image

BASE_URL = "http://127.0.0.1:5173/"
SHOT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "screenshots")
os.makedirs(SHOT_DIR, exist_ok=True)


def shot(page, name):
    path = os.path.join(SHOT_DIR, name)
    page.screenshot(path=path)
    return path


def open_tab(page, label):
    page.locator(".panel").first.locator(".tab", has_text=label).click()
    page.wait_for_timeout(150)


def open_right_tab(page, label):
    page.locator(".panel.right .tab", has_text=label).click()
    page.wait_for_timeout(150)


def vessel_names(page):
    slots = page.locator(".vessel-slot")
    names = []
    for i in range(slots.count()):
        names.append(slots.nth(i).locator(".vessel-name > span").first.inner_text().strip())
    return names


def slot_by_name(page, name):
    slots = page.locator(".vessel-slot")
    for i in range(slots.count()):
        nm = slots.nth(i).locator(".vessel-name > span").first.inner_text().strip()
        if nm == name:
            return slots.nth(i)
    raise RuntimeError(f"未找到器皿: {name}；现有: {vessel_names(page)}")


def select_vessel(page, name):
    # 用 dispatch_event 触发 click（预设装置卡片存在互相遮挡，真实坐标点击会被拦截）
    slot_by_name(page, name).locator(".vessel-name > span").first.dispatch_event("click")
    page.wait_for_timeout(150)


def add_apparatus(page, name_zh):
    open_tab(page, "器皿库")
    cards = page.locator(".reagent-card")
    for i in range(cards.count()):
        t = cards.nth(i).locator(".name-zh").inner_text().strip()
        if t == name_zh:
            cards.nth(i).click()
            page.wait_for_timeout(250)
            return vessel_names(page)[-1]
    raise RuntimeError(f"器皿库未找到: {name_zh}")


def search_reagent(page, query):
    open_tab(page, "试剂库")
    page.locator(".search-box").fill(query)
    page.wait_for_timeout(250)
    return page.locator(".reagent-list .reagent-card")


def reagent_result_names(page, query):
    cards = search_reagent(page, query)
    out = []
    for i in range(cards.count()):
        out.append(cards.nth(i).locator(".name-zh").inner_text().strip())
    return out


def open_reagent_modal(page, name_zh):
    cards = search_reagent(page, name_zh)
    for i in range(cards.count()):
        if cards.nth(i).locator(".name-zh").inner_text().strip() == name_zh:
            cards.nth(i).click()
            page.wait_for_selector(".modal-box")
            page.wait_for_timeout(120)
            return page.locator(".modal-box")
    raise RuntimeError(f"试剂库未找到: {name_zh}（query={name_zh}）")


def dose(page, name_zh, mode, value, pile=False, target=None):
    """通过定量投料弹窗加料。mode ∈ mass/mole/volumeConc。"""
    modal = open_reagent_modal(page, name_zh)
    modal.locator("select").nth(1).select_option(value=mode)
    page.wait_for_timeout(80)
    nums = modal.locator("input[type=number]")
    if mode == "volumeConc":
        nums.nth(0).fill(str(value[0]))
        nums.nth(1).fill(str(value[1]))
    else:
        nums.nth(0).fill(str(value))
    if target is not None:
        modal.locator("select").nth(0).select_option(label=target)
    if pile:
        modal.locator("#asSolidPile").check()
    modal.locator("button", has_text="确认加入").click()
    page.wait_for_selector(".modal-box", state="detached")
    page.wait_for_timeout(200)


def add_water(page, vessel_name, ml):
    btn = {"50": "💧50mL", "100": "💧100mL", "200": "💧200mL"}[str(ml)]
    slot_by_name(page, vessel_name).locator("button", has_text=btn).click()
    page.wait_for_timeout(200)


def pill_text(page, vessel_name):
    return slot_by_name(page, vessel_name).locator("div[style*='999px']").first.inner_text().strip()


def vessel_meta_text(page, vessel_name):
    return slot_by_name(page, vessel_name).locator(".vessel-meta").inner_text().strip()


def pill_temperature(page, vessel_name):
    import re
    m = re.search(r"([-\d.]+)\s*°C", pill_text(page, vessel_name))
    return float(m.group(1)) if m else None


def canvas_data_url(slot):
    return slot.locator("canvas").evaluate("c => c.toDataURL('image/png')")


def save_canvas(slot, path):
    data = canvas_data_url(slot)
    with open(path, "wb") as f:
        f.write(base64.b64decode(data.split(",", 1)[1]))
    return path


def grab_canvas_image(slot):
    data = canvas_data_url(slot)
    return Image.open(io.BytesIO(base64.b64decode(data.split(",", 1)[1]))).convert("RGBA")


def diff_ratio(img_a, img_b, threshold=24):
    """两帧画布逐像素差异占比。"""
    a = img_a.convert("RGB")
    b = img_b.convert("RGB")
    pa, pb = a.load(), b.load()
    changed = 0
    total = a.width * a.height
    for y in range(a.height):
        for x in range(a.width):
            ra, ga, ba = pa[x, y]
            rb, gb, bb = pb[x, y]
            if abs(ra - rb) + abs(ga - gb) + abs(ba - bb) > threshold:
                changed += 1
    return changed / total


def region_mean(img, box):
    """计算 RGBA 图指定区域的平均 R,G,B,A 与 '粉红度'(R-B)。"""
    r = img.convert("RGBA").crop(box)
    px = r.load()
    n = r.width * r.height
    sr = sg = sb = sa = 0
    for y in range(r.height):
        for x in range(r.width):
            cr, cg, cb, ca = px[x, y]
            sr += cr; sg += cg; sb += cb; sa += ca
    return {
        "r": round(sr / n, 1), "g": round(sg / n, 1), "b": round(sb / n, 1),
        "a": round(sa / n, 1), "pink": round((sr - sb) / n, 1),
    }


def bluish_pixel_fraction(img, box=None):
    """统计'液体状'蓝色半透明像素比例：B>G>R 且 alpha>15。"""
    r = img.convert("RGBA")
    if box:
        r = r.crop(box)
    px = r.load()
    cnt = 0
    n = r.width * r.height
    for y in range(r.height):
        for x in range(r.width):
            cr, cg, cb, ca = px[x, y]
            if ca > 15 and cb > 200 and cb >= cg and cg > cr:
                cnt += 1
    return round(cnt / n, 4)


def console_report(errors, page_errors):
    return {"console_errors": list(errors), "page_errors": list(page_errors)}


def wait_until(fn, timeout=30, interval=0.5, desc=""):
    start = time.time()
    last = None
    while time.time() - start < timeout:
        try:
            last = fn()
            if last:
                return last, round(time.time() - start, 1)
        except Exception as e:  # noqa: BLE001
            last = f"err:{e}"
        time.sleep(interval)
    return None, round(time.time() - start, 1)


# ---------------- 画布裁切几何复刻（与 VesselCanvasLayer 保持一致） ----------------
W, H, RIM_Y, BOTTOM_Y = 180, 210, 18, 196
BASE_HALF = (W - 36) / 2
REF_ASPECT = 0.82


def _wf_erlenmeyer(y):
    if y < 0.18:
        return 0.26
    if y < 0.85:
        return 0.26 + (0.98 - 0.26) * ((y - 0.18) / 0.67)
    return 0.98


def _wf_round_bottom(y):
    if y < 0.22:
        return 0.22
    u = (y - 0.22) / 0.78
    return 0.22 + 0.76 * math.sin(min(1.0, u) * math.pi)


def _wf_separatory(y):
    if y < 0.15:
        return 0.4
    if y < 0.75:
        return 0.4 + 0.58 * math.sin(((y - 0.15) / 0.6) * math.pi)
    return max(0.12, 0.4 - (y - 0.75) * 1.1)


def interior_bounds(apparatus_id, py):
    aspect, wf = {
        "erlenmeyer_flask": (0.78, _wf_erlenmeyer),
        "round_bottom_flask": (0.85, _wf_round_bottom),
        "separatory_funnel": (0.55, _wf_separatory),
    }[apparatus_id]
    yn = max(0.0, min(1.0, (py - RIM_Y) / (BOTTOM_Y - RIM_Y)))
    half = BASE_HALF * min(1.0, aspect / REF_ASPECT) * wf(yn)
    return W / 2 - half, W / 2 + half


def liquid_pixels_outside(img, apparatus_id, pad=2.0):
    """启发式检查：位于玻璃内壁轮廓之外的'液体色'像素数与占比。"""
    rgba = img.convert("RGBA")
    px = rgba.load()
    outside = 0
    liquid_like = 0
    for y in range(H):
        left, right = interior_bounds(apparatus_id, y)
        for x in range(W):
            r, g, b, a = px[x, y]
            if a > 15 and b > 200 and b >= g and g > r:
                liquid_like += 1
                if x < left - pad or x > right + pad:
                    outside += 1
    return {"liquid_like_px": liquid_like, "outside_px": outside}


def parse_float(text, default=None):
    import re
    m = re.search(r"-?\d+(?:\.\d+)?", text or "")
    return float(m.group(0)) if m else default
