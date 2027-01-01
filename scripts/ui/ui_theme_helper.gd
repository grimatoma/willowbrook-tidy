class_name UIThemeHelper
extends RefCounted

## Cozy storybook UI StyleBox & theme builders so every button, panel, and badge
## looks warm, crisp, and handcrafted out of the box.

const COL_CREAM := Color("#FFF7EB")
const COL_WARM_PANEL := Color("#F7E8D2")
const COL_BROWN := Color("#5C3A21")
const COL_BROWN_SOFT := Color("#8B6345")
const COL_CORAL := Color("#E57A6B")
const COL_MINT := Color("#4FA87B")
const COL_GOLD := Color("#E8A838")
const COL_AMBER := Color("#D97A2B")
const COL_DARK_SCRIM := Color(0.16, 0.10, 0.06, 0.62)


static func make_panel_style(
	bg: Color = COL_CREAM,
	border: Color = COL_BROWN,
	radius: int = 22,
	border_w: int = 4,
	shadow_px: int = 6
) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(border_w)
	sb.set_corner_radius_all(radius)
	if shadow_px > 0:
		sb.shadow_color = Color(0.24, 0.14, 0.08, 0.20)
		sb.shadow_size = shadow_px
		sb.shadow_offset = Vector2(0, 4)
	return sb


static func style_button(btn: Button, bg: Color = COL_CORAL, text_col: Color = Color.WHITE, radius: int = 18, font_size: int = 28) -> void:
	btn.add_theme_font_size_override("font_size", font_size)
	btn.add_theme_color_override("font_color", text_col)
	btn.add_theme_color_override("font_hover_color", text_col)
	btn.add_theme_color_override("font_pressed_color", text_col)
	btn.add_theme_color_override("font_disabled_color", Color(0.88, 0.84, 0.78))
	btn.add_theme_stylebox_override("normal", make_panel_style(bg, COL_BROWN, radius, 4, 4))
	btn.add_theme_stylebox_override("hover", make_panel_style(bg.lightened(0.08), COL_BROWN, radius, 4, 4))
	btn.add_theme_stylebox_override("pressed", make_panel_style(bg.darkened(0.10), COL_BROWN, radius, 4, 1))
	btn.add_theme_stylebox_override("disabled", make_panel_style(Color("#C6B8A8"), COL_BROWN_SOFT, radius, 3, 0))
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND


static func golf_score_color(par_score: int) -> Color:
	if par_score < 0:
		return COL_MINT
	elif par_score == 0:
		return Color("#5A9B8E")
	elif par_score == 1:
		return COL_GOLD
	else:
		return COL_AMBER
