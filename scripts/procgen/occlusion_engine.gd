class_name OcclusionEngine
extends RefCounted

## Pure true opaque-pixel hit-testing and occlusion math shared identically
## between procedural validation and live gameplay.

class SimItem extends RefCounted:
	var uid: int = 0
	var item_def: ItemDefinition
	var category_id: StringName = &""
	var position: Vector2 = Vector2.ZERO
	var rotation: float = 0.0
	var scale: Vector2 = Vector2.ONE
	var stack_z: int = 0
	var elevation_layer: int = 0
	var active: bool = true

	var xform: Transform2D = Transform2D.IDENTITY
	var inv_xform: Transform2D = Transform2D.IDENTITY
	var world_rect: Rect2 = Rect2()
	var occlusion_ratio: float = 0.0
	var blocking_uids: PackedInt32Array = PackedInt32Array()

	func rebuild_transform() -> void:
		item_def.ensure_mask_cached()
		xform = Transform2D(rotation, scale, 0.0, position)
		inv_xform = xform.affine_inverse()
		var half: Vector2 = item_def.get_texture_size() * 0.5
		var c0: Vector2 = xform * Vector2(-half.x, -half.y)
		var c1: Vector2 = xform * Vector2(half.x, -half.y)
		var c2: Vector2 = xform * Vector2(half.x, half.y)
		var c3: Vector2 = xform * Vector2(-half.x, half.y)
		var min_x: float = minf(minf(c0.x, c1.x), minf(c2.x, c3.x))
		var min_y: float = minf(minf(c0.y, c1.y), minf(c2.y, c3.y))
		var max_x: float = maxf(maxf(c0.x, c1.x), maxf(c2.x, c3.x))
		var max_y: float = maxf(maxf(c0.y, c1.y), maxf(c2.y, c3.y))
		world_rect = Rect2(Vector2(min_x, min_y), Vector2(max_x - min_x, max_y - min_y))


static func hit_test_world_point(world_pos: Vector2, sorted_desc_items: Array) -> SimItem:
	## Expects items sorted by stack_z DESCENDING. Returns the top-most active item
	## whose actual opaque artwork covers world_pos.
	for item in sorted_desc_items:
		var sim: SimItem = item
		if not sim.active:
			continue
		if not sim.world_rect.has_point(world_pos):
			continue
		var local_pt: Vector2 = sim.inv_xform * world_pos
		if sim.item_def.is_local_point_opaque(local_pt):
			return sim
	return null


static func compute_item_occlusion(target: SimItem, all_items: Array) -> void:
	## Computes true opaque-on-opaque occlusion ratio for `target` against all
	## active higher-stack_z items, ignoring transparent bounding-box margins on BOTH sprites.
	if not target.active:
		target.occlusion_ratio = 0.0
		target.blocking_uids = PackedInt32Array()
		return

	var samples: PackedVector2Array = target.item_def.get_opaque_samples()
	var sample_count: int = samples.size()
	if sample_count == 0:
		target.occlusion_ratio = 0.0
		target.blocking_uids = PackedInt32Array()
		return

	var candidates: Array[SimItem] = []
	for other in all_items:
		var b: SimItem = other
		if not b.active or b.uid == target.uid:
			continue
		if b.stack_z <= target.stack_z:
			continue
		if b.world_rect.intersects(target.world_rect):
			candidates.append(b)

	if candidates.is_empty():
		target.occlusion_ratio = 0.0
		target.blocking_uids = PackedInt32Array()
		return

	var occluded_count: int = 0
	var blocker_set: Dictionary = {}
	var cand_count: int = candidates.size()

	for i in range(sample_count):
		var world_p: Vector2 = target.xform * samples[i]
		for ci in range(cand_count):
			var b: SimItem = candidates[ci]
			if not b.world_rect.has_point(world_p):
				continue
			if b.item_def.is_local_point_opaque(b.inv_xform * world_p):
				occluded_count += 1
				blocker_set[b.uid] = true
				break

	target.occlusion_ratio = float(occluded_count) / float(sample_count)
	var uids := PackedInt32Array()
	for k in blocker_set.keys():
		uids.append(int(k))
	target.blocking_uids = uids


static func recompute_all(all_items: Array) -> void:
	for item in all_items:
		compute_item_occlusion(item, all_items)


static func recompute_under_removed(removed: SimItem, all_items: Array) -> Array[SimItem]:
	## Fast incremental update after `removed` leaves the board: only updates lower items
	## whose world AABB intersected `removed`.
	var updated: Array[SimItem] = []
	for item in all_items:
		var sim: SimItem = item
		if not sim.active:
			continue
		if sim.stack_z >= removed.stack_z:
			continue
		if sim.world_rect.intersects(removed.world_rect):
			compute_item_occlusion(sim, all_items)
			updated.append(sim)
	return updated
