class_name CameraController
extends Camera2D

## Portrait mobile camera controller supporting tap vs. single-finger drag-pan,
## two-finger pinch-zoom, and desktop mouse-drag + scroll-wheel testing.

signal board_tapped(world_pos: Vector2)

const TAP_MAX_DIST := 15.0
const MIN_ZOOM := 0.55
const MAX_ZOOM := 2.60

var world_bounds: Rect2 = Rect2(-700, -700, 1400, 1400)
var input_enabled: bool = true

var _touches: Dictionary = {} # touch_index -> Vector2 screen pos
var _touch_start_pos: Vector2 = Vector2.ZERO
var _touch_moved: bool = false
var _pinch_start_dist: float = 0.0
var _pinch_start_zoom: float = 1.0
var _mouse_dragging: bool = false
var _mouse_start_pos: Vector2 = Vector2.ZERO
var _mouse_moved: bool = false


func configure_for_diorama(world_size: Vector2) -> void:
	var pad := Vector2(180, 320)
	world_bounds = Rect2(-world_size * 0.5 - pad, world_size + pad * 2.0)
	var vp_size := get_viewport_rect().size
	if vp_size.x <= 10.0:
		vp_size = Vector2(1080, 1920)
	# Frame the diorama comfortably inside the clear center viewport (between top Missions & bottom Bank)
	var fit_zoom: float = clampf((vp_size.x * 1.02) / maxf(400.0, world_size.x * 0.88), MIN_ZOOM, 1.35)
	zoom = Vector2(fit_zoom, fit_zoom)
	position = Vector2(0.0, world_size.y * 0.02)
	_clamp_position()


func frame_full_diorama_animated(world_size: Vector2) -> void:
	var vp_size := get_viewport_rect().size
	if vp_size.x <= 10.0:
		vp_size = Vector2(1080, 1920)
	var fit_zoom: float = clampf(minf((vp_size.x * 0.96) / world_size.x, (vp_size.y * 0.65) / world_size.y), MIN_ZOOM, 1.25)
	var tw := create_tween().set_parallel(true)
	tw.tween_property(self, "position", Vector2.ZERO, 0.55).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(self, "zoom", Vector2(fit_zoom, fit_zoom), 0.55).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)


func _unhandled_input(event: InputEvent) -> void:
	if not input_enabled:
		return

	# Touch events (real mobile + emulated touch)
	if event is InputEventScreenTouch:
		var te: InputEventScreenTouch = event
		if te.pressed:
			_touches[te.index] = te.position
			if _touches.size() == 1:
				_touch_start_pos = te.position
				_touch_moved = false
			elif _touches.size() == 2:
				_touch_moved = true
				var pts := _touches.values()
				_pinch_start_dist = maxf(10.0, (pts[0] as Vector2).distance_to(pts[1] as Vector2))
				_pinch_start_zoom = zoom.x
		else:
			var was_single_tap: bool = (_touches.size() == 1 and not _touch_moved)
			_touches.erase(te.index)
			if was_single_tap:
				var world_p: Vector2 = _screen_to_world(te.position)
				board_tapped.emit(world_p)
		return

	if event is InputEventScreenDrag:
		var de: InputEventScreenDrag = event
		var prev_pos: Vector2 = _touches.get(de.index, de.position)
		_touches[de.index] = de.position
		if _touches.size() == 1:
			if de.position.distance_to(_touch_start_pos) > TAP_MAX_DIST:
				_touch_moved = true
			if _touch_moved:
				position -= (de.position - prev_pos) / zoom.x
				_clamp_position()
		elif _touches.size() >= 2:
			_touch_moved = true
			var pts := _touches.values()
			var dist: float = maxf(10.0, (pts[0] as Vector2).distance_to(pts[1] as Vector2))
			if _pinch_start_dist > 10.0:
				var new_z: float = clampf(_pinch_start_zoom * (dist / _pinch_start_dist), MIN_ZOOM, MAX_ZOOM)
				zoom = Vector2(new_z, new_z)
				_clamp_position()
		return

	# Desktop mouse scroll zoom & fallback mouse handling (when touch emulation is disabled)
	if event is InputEventMouseButton:
		var mb: InputEventMouseButton = event
		if mb.button_index == MOUSE_BUTTON_WHEEL_UP and mb.pressed:
			_zoom_at_screen_pos(mb.position, 1.12)
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN and mb.pressed:
			_zoom_at_screen_pos(mb.position, 1.0 / 1.12)
		elif mb.button_index == MOUSE_BUTTON_RIGHT:
			_mouse_dragging = mb.pressed
			_mouse_start_pos = mb.position
			_mouse_moved = false
	elif event is InputEventMouseMotion and _mouse_dragging:
		var mm: InputEventMouseMotion = event
		position -= mm.relative / zoom.x
		_clamp_position()


func _zoom_at_screen_pos(screen_pos: Vector2, factor: float) -> void:
	var before := _screen_to_world(screen_pos)
	var new_z: float = clampf(zoom.x * factor, MIN_ZOOM, MAX_ZOOM)
	zoom = Vector2(new_z, new_z)
	var after := _screen_to_world(screen_pos)
	position += (before - after)
	_clamp_position()


func _screen_to_world(screen_pos: Vector2) -> Vector2:
	return get_canvas_transform().affine_inverse() * screen_pos


func _clamp_position() -> void:
	var half_x := world_bounds.size.x * 0.42
	var half_y := world_bounds.size.y * 0.42
	position.x = clampf(position.x, world_bounds.position.x + world_bounds.size.x * 0.5 - half_x, world_bounds.position.x + world_bounds.size.x * 0.5 + half_x)
	position.y = clampf(position.y, world_bounds.position.y + world_bounds.size.y * 0.5 - half_y, world_bounds.position.y + world_bounds.size.y * 0.5 + half_y)
