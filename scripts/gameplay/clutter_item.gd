class_name ClutterItem
extends Node2D

## Visual node representing one stacked clutter prop on the isometric diorama.
## Displays dynamic stack-height drop shadow, occlusion depth dimming, wiggle/pulse feedback,
## and optional live opaque-pixel occlusion % debug badge.

var sim_item: OcclusionEngine.SimItem
var _sprite: Sprite2D
var _shadow: Sprite2D
var _debug_label: Label
var _is_blocked: bool = false
var _home_pos: Vector2 = Vector2.ZERO
var _active_tween: Tween


func setup(sim: OcclusionEngine.SimItem, occlusion_threshold: float, show_debug: bool = false) -> void:
	sim_item = sim
	position = sim.position
	_home_pos = sim.position
	rotation = sim.rotation
	scale = sim.scale
	z_index = sim.stack_z

	_shadow = Sprite2D.new()
	_shadow.texture = sim.item_def.texture
	_shadow.centered = true
	_shadow.modulate = Color(0.18, 0.10, 0.06, 0.24)
	_shadow.z_index = -1
	# Slight shadow offset proportional to local stack depth
	var lift: float = clampf(float(sim.stack_z % 1000) * 0.16, 4.0, 26.0)
	_shadow.position = Vector2(lift * 0.85, lift * 1.15).rotated(-rotation)
	add_child(_shadow)

	_sprite = Sprite2D.new()
	_sprite.texture = sim.item_def.texture
	_sprite.centered = true
	add_child(_sprite)

	_debug_label = Label.new()
	_debug_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_debug_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_debug_label.position = Vector2(-120, -64)
	_debug_label.size = Vector2(240, 128)
	_debug_label.add_theme_font_size_override("font_size", 112)
	_debug_label.add_theme_color_override("font_outline_color", Color(0.1, 0.06, 0.04, 0.95))
	_debug_label.add_theme_constant_override("outline_size", 24)
	_debug_label.rotation = -rotation
	_debug_label.z_index = 2
	add_child(_debug_label)

	refresh_occlusion_visual(occlusion_threshold, show_debug, true)


func refresh_occlusion_visual(occlusion_threshold: float, show_debug: bool, instant: bool = false) -> void:
	if sim_item == null:
		return
	var blocked: bool = sim_item.occlusion_ratio > occlusion_threshold
	_is_blocked = blocked
	var target_col: Color = Color(0.75, 0.72, 0.78, 1.0) if blocked else Color.WHITE

	if instant or not is_inside_tree():
		_sprite.modulate = target_col
	else:
		var tw := create_tween()
		tw.tween_property(_sprite, "modulate", target_col, 0.16).set_trans(Tween.TRANS_SINE)

	_debug_label.visible = show_debug
	if show_debug:
		var pct: int = int(round(sim_item.occlusion_ratio * 100.0))
		_debug_label.text = "%d%%" % pct
		_debug_label.add_theme_color_override(
			"font_color",
			Color("#FF6B6B") if blocked else Color("#6BF29B")
		)


func play_blocked_wiggle() -> void:
	if _active_tween and _active_tween.is_valid():
		_active_tween.kill()
	position = _home_pos
	_active_tween = create_tween()
	_active_tween.tween_property(self, "position:x", _home_pos.x - 8.0, 0.045)
	_active_tween.tween_property(self, "position:x", _home_pos.x + 8.0, 0.055)
	_active_tween.tween_property(self, "position:x", _home_pos.x - 4.0, 0.045)
	_active_tween.tween_property(self, "position:x", _home_pos.x, 0.045)


func play_blocker_pulse() -> void:
	var base_col: Color = Color(0.75, 0.72, 0.78, 1.0) if _is_blocked else Color.WHITE
	var tw := create_tween()
	tw.tween_property(_sprite, "modulate", Color(1.35, 1.15, 0.78, 1.0), 0.10)
	tw.tween_property(_sprite, "modulate", base_col, 0.24)
	var base_sc := sim_item.scale
	var tw_s := create_tween()
	tw_s.tween_property(self, "scale", base_sc * 1.09, 0.10)
	tw_s.tween_property(self, "scale", base_sc, 0.20)
