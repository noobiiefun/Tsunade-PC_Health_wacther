"""System tray (Hidden Icon Menu) for Katsuyu background agent."""

from collections.abc import Callable

from PIL import Image, ImageDraw
import pystray


def create_katsuyu_icon(size: int = 64) -> Image.Image:
    """Draw a simple Katsuyu-inspired white/teal slug badge icon."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    # Soft teal background circle
    draw.ellipse((4, 4, size - 4, size - 4), fill=(26, 138, 128, 255))
    # White Katsuyu body silhouette
    draw.ellipse((14, 22, size - 14, size - 14), fill=(255, 255, 255, 255))
    # Two small feelers / antennae
    draw.line((24, 24, 18, 14), fill=(255, 255, 255, 255), width=4)
    draw.line((40, 24, 46, 14), fill=(255, 255, 255, 255), width=4)
    # Teal markings
    draw.ellipse((24, 32, 30, 38), fill=(26, 138, 128, 255))
    draw.ellipse((34, 32, 40, 38), fill=(26, 138, 128, 255))
    return img


def run_tray(
    get_status_text: Callable[[], str],
    on_toggle_pause: Callable[[], bool],
    on_exit: Callable[[], None],
) -> None:
    """Start the Windows/Linux system tray icon with a minimal menu."""

    def handle_toggle(icon: pystray.Icon, _item: pystray.MenuItem) -> None:
        paused = on_toggle_pause()
        icon.title = "Katsuyu (Paused)" if paused else "Katsuyu (Active)"

    def handle_exit(icon: pystray.Icon, _item: pystray.MenuItem) -> None:
        on_exit()
        icon.stop()

    menu = pystray.Menu(
        pystray.MenuItem(lambda _item: get_status_text(), None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Pause / Resume", handle_toggle),
        pystray.MenuItem("Exit Katsuyu", handle_exit),
    )

    icon = pystray.Icon(
        name="katsuyu",
        icon=create_katsuyu_icon(),
        title="Katsuyu (Active)",
        menu=menu,
    )
    icon.run()
