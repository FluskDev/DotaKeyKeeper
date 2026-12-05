"""Генератор иконки приложения: PNG для интерфейса и .ico для сборки .exe.

Источник — готовая иконка из app/assets/icon-source.png (прозрачный PNG 4096×4096).
Если исходника нет, рисуется запасной вариант.

Запуск: python app/make_icon.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE_PATH = ROOT / "app" / "assets" / "icon-source.png"
PNG_PATH = ROOT / "ui" / "assets" / "icon.png"
ICO_ASSETS_PATH = ROOT / "ui" / "assets" / "icon.ico"
ICO_PATH = ROOT / "build" / "icon.ico"

COAL = (22, 24, 27, 255)
COAL_DARK = (12, 13, 15, 255)
WINE = (74, 23, 21, 255)
WINE_DARK = (46, 14, 13, 255)
GOLD = (201, 164, 90, 255)
GOLD_HI = (232, 203, 134, 255)
GOLD_DARK = (140, 110, 52, 255)

SIZE = 1024


def draw_icon() -> Image.Image:
    image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    def rounded(diamond: tuple[int, int, int, int], radius: int, fill) -> None:
        draw.rounded_rectangle(diamond, radius=radius, fill=fill)

    # Нижняя тёмная плитка с бордовой кромкой.
    rounded((92, 400, 932, 880), 90, WINE_DARK)
    rounded((140, 430, 884, 840), 70, COAL_DARK)
    draw.polygon(
        [(512, 812), (760, 470), (884, 430), (884, 840), (512, 840), (140, 840), (140, 430), (264, 470)],
        fill=(18, 19, 22, 255),
    )
    draw.polygon(
        [(512, 812), (760, 470), (884, 430), (884, 840), (140, 840), (140, 430), (264, 470)],
        outline=WINE,
        width=10,
    )
    draw.line([(512, 300), (512, 800)], fill=(40, 20, 20, 255), width=10)

    # Верхняя плитка: тёмный ромб в золотой рамке.
    top = [(512, 96), (930, 330), (930, 500), (512, 730), (94, 500), (94, 330)]
    draw.polygon(top, fill=COAL, outline=GOLD, width=16)
    draw.polygon(
        [(512, 130), (898, 348), (898, 486), (512, 698), (126, 486), (126, 348)],
        fill=(30, 33, 37, 255),
    )
    draw.polygon(
        [(512, 130), (898, 348), (898, 486), (512, 698), (126, 486), (126, 348)],
        outline=GOLD_DARK,
        width=6,
    )

    # Ключ: головка, стержень, зубцы.
    head_r = 118
    head_c = (430, 400)
    draw.ellipse(
        (head_c[0] - head_r, head_c[1] - head_r, head_c[0] + head_r, head_c[1] + head_r),
        fill=GOLD,
        outline=GOLD_HI,
        width=10,
    )
    draw.ellipse(
        (head_c[0] - 56, head_c[1] - 60, head_c[0] + 8, head_c[1] + 4),
        fill=(30, 33, 37, 255),
    )
    draw.rounded_rectangle((520, 356, 700, 444), radius=28, fill=GOLD, outline=GOLD_HI, width=8)
    draw.rounded_rectangle((660, 300, 760, 500), radius=26, fill=GOLD, outline=GOLD_HI, width=8)
    draw.rounded_rectangle((740, 340, 860, 460), radius=26, fill=GOLD, outline=GOLD_HI, width=8)

    return image


def load_source() -> Image.Image:
    """Готовая иконка, если она есть; иначе — нарисованная запасная."""
    if SOURCE_PATH.is_file():
        image = Image.open(SOURCE_PATH).convert("RGBA")
        return image
    return draw_icon()


def main() -> None:
    PNG_PATH.parent.mkdir(parents=True, exist_ok=True)
    ICO_PATH.parent.mkdir(parents=True, exist_ok=True)
    image = load_source()

    # Для интерфейса достаточно 512×512: файл получается в десятки раз легче.
    interface = image.copy()
    interface.thumbnail((512, 512), Image.LANCZOS)
    interface.save(PNG_PATH, optimize=True)

    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    for path in (ICO_ASSETS_PATH, ICO_PATH):
        image.resize((256, 256), Image.LANCZOS).save(path, sizes=sizes)

    print(f"источник: {SOURCE_PATH if SOURCE_PATH.is_file() else 'нарисованный'}")
    print(f"PNG: {PNG_PATH} ({interface.size[0]}×{interface.size[1]})")
    print(f"ICO: {ICO_ASSETS_PATH}")
    print(f"ICO: {ICO_PATH}")


if __name__ == "__main__":
    main()
