class_name ClutterBoard
extends Node2D

## Renders the isometric diorama, manages active ClutterItem nodes, handles pixel-accurate
## top-most picking with configurable opaque-pixel occlusion, and supports Before/After peek.

signal item_picked(sim_item: OcclusionEngine.SimItem, screen_pos: Vector2)
signal item_blocked(sim_item: OcclusionEngine.SimItem)

var blueprint: SceneBlueprint
var generated_level: ClutterGenerator.GeneratedLevel
var occlusion_threshold: float = 0.30
var show_debug: bool = false

var _bg_sprite: Sprite2D
var _clutter_root: Node2D
var _before_snapshot_root: Node2D
var _sparkle_root: Node2D
var _sim_items: Array[OcclusionEngine.SimItem] = []
var _desc_sorted_items: Array[OcclusionEngine.SimItem] = []
var _item_nodes: Dictionary = {} # uid -> ClutterItem


func _ready() -> void:
	_bg_sprite = Sprite2D.new()
	_bg_sprite.centered = true
	_bg_sprite.z_index = -100
	add_child(_bg_sprite)

	_before_snapshot_root = Node2D.new()
	_before_snapshot_root.visible = false
	_before_snapshot_root.z_index = 1
	add_child(_before_snapshot_root)

	_clutter_root = Node2D.new()
	_clutter_root.z_index = 2
	add_child(_clutter_root)

	_sparkle_root = Node2D.new()
	_sparkle_root.z_index = 3500
	add_child(_sparkle_root)


func build_board(bp: SceneBlueprint, level: ClutterGenerator.GeneratedLevel, occ_thresh: float, debug_on: bool) -> void:
	blueprint = bp
	generated_level = level
	occlusion_threshold = occ_thresh
	show_debug = debug_on

	for c in _clutter_root.get_children():
		c.queue_free()
	for c in _before_snapshot_root.get_children():
		c.queue_free()
	for c in _sparkle_root.get_children():
		c.queue_free()
	_item_nodes.clear()
	_sim_items.clear()
	_desc_sorted_items.clear()

	# Setup isometric diorama background scaled cleanly to blueprint.diorama_world_size
	var tex := GameManager.load_texture_safe(bp.diorama_texture_path)
	if tex != null:
		_bg_sprite.texture = tex
		var ts := tex.get_size()
		_bg_sprite.scale = Vector2(bp.diorama_world_size.x / maxf(1.0, ts.x), bp.diorama_world_size.y / maxf(1.0, ts.y))

	for src in level.items:
		var sim := OcclusionEngine.SimItem.new()
		sim.uid = src.uid
		sim.item_def = src.item_def
		sim.category_id = src.category_id
		sim.position = src.position
		sim.rotation = src.rotation
		sim.scale = src.scale
		sim.stack_z = src.stack_z
		sim.elevation_layer = src.elevation_layer
		sim.active = true
		sim.rebuild_transform()
		_sim_items.append(sim)

	OcclusionEngine.recompute_all(_sim_items)

	_desc_sorted_items = _sim_items.duplicate()
	_desc_sorted_items.sort_custom(func(a, b): return a.stack_z > b.stack_z)

	for sim in _sim_items:
		var node := ClutterItem.new()
		node.setup(sim, occlusion_threshold, show_debug)
		_clutter_root.add_child(node)
		_item_nodes[sim.uid] = node

		# Build lightweight hidden "Before" snapshot sprite for victory Before/After reveal
		var ghost := Sprite2D.new()
		ghost.texture = sim.item_def.texture
		ghost.centered = true
		ghost.position = sim.position
		ghost.rotation = sim.rotation
		ghost.scale = sim.scale
		ghost.z_index = sim.stack_z
		_before_snapshot_root.add_child(ghost)

	queue_redraw()


func set_occlusion_threshold(new_thresh: float) -> void:
	occlusion_threshold = clampf(new_thresh, 0.0, 1.0)
	for uid in _item_nodes.keys():
		var node: ClutterItem = _item_nodes[uid]
		if is_instance_valid(node):
			node.refresh_occlusion_visual(occlusion_threshold, show_debug)


func set_debug_overlay(enabled: bool) -> void:
	show_debug = enabled
	for uid in _item_nodes.keys():
		var node: ClutterItem = _item_nodes[uid]
		if is_instance_valid(node):
			node.refresh_occlusion_visual(occlusion_threshold, show_debug, true)
	queue_redraw()


func set_peek_before(show_before: bool) -> void:
	_before_snapshot_root.visible = show_before


func spawn_clean_sparkles() -> void:
	if blueprint == null:
		return
	var rng := RandomNumberGenerator.new()
	rng.seed = 777
	for z in blueprint.zones:
		for _i in range(5):
			var pt := ClutterGenerator._random_point_in_polygon(z.polygon, rng)
			var star := Label.new()
			star.text = "✦"
			star.add_theme_font_size_override("font_size", rng.randi_range(28, 48))
			star.add_theme_color_override("font_color", Color("#FFF3B0"))
			star.add_theme_color_override("font_outline_color", Color("#D4883A"))
			star.add_theme_constant_override("outline_size", 4)
			star.position = pt - Vector2(18, 22)
			star.modulate.a = 0.0
			_sparkle_root.add_child(star)

			var tw := create_tween().set_loops()
			tw.tween_interval(rng.randf_range(0.0, 1.1))
			tw.tween_property(star, "modulate:a", 1.0, 0.45).set_trans(Tween.TRANS_SINE)
			tw.tween_property(star, "scale", Vector2(1.25, 1.25), 0.35)
			tw.tween_property(star, "modulate:a", 0.0, 0.55).set_trans(Tween.TRANS_SINE)
			tw.tween_property(star, "scale", Vector2(0.85, 0.85), 0.1)


func try_pick_at_world_pos(world_pos: Vector2) -> void:
	var hit: OcclusionEngine.SimItem = OcclusionEngine.hit_test_world_point(world_pos, _desc_sorted_items)
	if hit == null:
		return

	if hit.occlusion_ratio > occlusion_threshold:
		var blocked_node: ClutterItem = _item_nodes.get(hit.uid, null)
		if is_instance_valid(blocked_node):
			blocked_node.play_blocked_wiggle()
		# Highlight the actual upper items pinning this object!
		for buid in hit.blocking_uids:
			var bnode: ClutterItem = _item_nodes.get(buid, null)
			if is_instance_valid(bnode):
				bnode.play_blocker_pulse()
		SoundFX.play("blocked")
		SoundFX.vibrate(18)
		item_blocked.emit(hit)
		return

	# Pickable! Compute screen position before removing visual node
	var screen_pos: Vector2 = get_viewport().get_canvas_transform() * hit.position
	hit.active = false
	var node: ClutterItem = _item_nodes.get(hit.uid, null)
	if is_instance_valid(node):
		node.queue_free()
	_item_nodes.erase(hit.uid)

	var updated: Array[OcclusionEngine.SimItem] = OcclusionEngine.recompute_under_removed(hit, _sim_items)
	for u in updated:
		var unode: ClutterItem = _item_nodes.get(u.uid, null)
		if is_instance_valid(unode):
			unode.refresh_occlusion_visual(occlusion_threshold, show_debug)

	item_picked.emit(hit, screen_pos)


func _draw() -> void:
	if not show_debug or blueprint == null:
		return
	var colors := [
		Color(0.25, 0.85, 0.45, 0.22),
		Color(0.30, 0.65, 0.95, 0.22),
		Color(0.95, 0.60, 0.25, 0.22),
		Color(0.85, 0.35, 0.75, 0.22),
	]
	for i in range(blueprint.zones.size()):
		var z: PlacementZoneData = blueprint.zones[i]
		if z.polygon.size() < 3:
			continue
		var c: Color = colors[i % colors.size()]
		draw_colored_polygon(z.polygon, c)
		var border := z.polygon.duplicate()
		border.append(z.polygon[0])
		draw_polyline(border, Color(c.r, c.g, c.b, 0.85), 4.0, true)
