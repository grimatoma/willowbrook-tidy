class_name ClutterGenerator
extends RefCounted

## Deterministic procedural clutter generator for isometric dioramas.
## Samples rich semantic variety from category sprite sheets, places layered clutter piles
## inside diorama PlacementZones, and validates guaranteed Par-5 solvability via LevelValidator.

class GeneratedLevel extends RefCounted:
	var seed_used: int = 0
	var attempts: int = 0
	var items: Array[OcclusionEngine.SimItem] = []
	var mission_queue: Array[Dictionary] = []
	var report: LevelValidator.ValidationReport


static func generate_validated_level(
	blueprint: SceneBlueprint,
	categories_map: Dictionary,
	base_seed: int,
	occlusion_threshold: float = 0.30,
	max_attempts: int = 40
) -> GeneratedLevel:
	var best_fallback: GeneratedLevel = null
	var best_fallback_peak: int = 999

	for attempt in range(max_attempts):
		var seed_val: int = base_seed + attempt * 7919
		var candidate := _generate_candidate(blueprint, categories_map, seed_val)
		candidate.attempts = attempt + 1

		# Precompute exact 128-bit opaque overlap graph ONCE per candidate layout!
		var graph := LevelValidator.build_graph(candidate.items)
		for i in range(candidate.items.size()):
			candidate.items[i].occlusion_ratio = graph.initial_ratios[i]

		# Evaluate initial mission queue
		var rep := LevelValidator.simulate(
			candidate.items,
			candidate.mission_queue,
			blueprint.initial_active_missions,
			blueprint.max_active_missions,
			occlusion_threshold,
			blueprint.max_solver_peak_bank,
			blueprint.min_buried_ratio,
			blueprint.min_solver_peak_bank,
			graph
		)
		candidate.report = rep

		if rep.valid:
			return candidate

		# Fast Repair: Reuse precomputed `graph` across up to 16 smart Mission Queue permutations!
		if rep.initial_buried_ratio >= blueprint.min_buried_ratio:
			var rng := RandomNumberGenerator.new()
			rng.seed = seed_val + 99991
			for _perm in range(16):
				var alt_queue: Array[Dictionary] = _permute_mission_queue(candidate.mission_queue, candidate.items, rng)
				var alt_rep := LevelValidator.simulate(
					candidate.items,
					alt_queue,
					blueprint.initial_active_missions,
					blueprint.max_active_missions,
					occlusion_threshold,
					blueprint.max_solver_peak_bank,
					blueprint.min_buried_ratio,
					blueprint.min_solver_peak_bank,
					graph
				)
				if alt_rep.valid:
					candidate.mission_queue = alt_queue
					candidate.report = alt_rep
					return candidate
				if alt_rep.clearable and alt_rep.solver_peak_bank < best_fallback_peak:
					best_fallback_peak = alt_rep.solver_peak_bank
					var fb := GeneratedLevel.new()
					fb.seed_used = seed_val
					fb.attempts = attempt + 1
					fb.items = candidate.items
					fb.mission_queue = alt_queue
					fb.report = alt_rep
					best_fallback = fb

		if rep.clearable and rep.solver_peak_bank < best_fallback_peak:
			best_fallback_peak = rep.solver_peak_bank
			best_fallback = candidate

	# Always return best clearable layout if strict tension bounds were tight
	return best_fallback


static func _generate_candidate(
	blueprint: SceneBlueprint,
	categories_map: Dictionary,
	seed_val: int
) -> GeneratedLevel:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_val

	var level := GeneratedLevel.new()
	level.seed_used = seed_val

	# 1. Resolve compatible categories (respecting exclusive_with rules)
	var chosen_cats: Array[CategoryDefinition] = []
	var chosen_ids: Dictionary = {}
	for cid_str in blueprint.category_ids:
		var cid := StringName(cid_str)
		if not categories_map.has(cid):
			continue
		var cat_def: CategoryDefinition = categories_map[cid]
		if cat_def.items.is_empty():
			continue
		var conflict: bool = false
		for ex in cat_def.exclusive_with:
			if chosen_ids.has(ex):
				conflict = true
				break
		if not conflict:
			chosen_cats.append(cat_def)
			chosen_ids[cid] = true

	if chosen_cats.is_empty():
		return level

	# 2. Partition target_item_count into category missions (4..8 items per mission)
	var cat_counts: Dictionary = {}
	var n_cats: int = chosen_cats.size()
	var base_per_cat: int = maxi(4, blueprint.target_item_count / n_cats)
	var remainder: int = maxi(0, blueprint.target_item_count - base_per_cat * n_cats)

	var shuffled_cats: Array[CategoryDefinition] = chosen_cats.duplicate()
	_shuffle_array(shuffled_cats, rng)

	var mission_queue: Array[Dictionary] = []
	var spawn_pool: Array[ItemDefinition] = []

	for i in range(shuffled_cats.size()):
		var cat: CategoryDefinition = shuffled_cats[i]
		var total_for_cat: int = base_per_cat + (1 if i < remainder else 0)
		cat_counts[cat.id] = total_for_cat

		# Split larger category counts into 2 missions of 4-7 items so missions flow briskly!
		if total_for_cat >= 11:
			var wave1: int = total_for_cat / 2
			var wave2: int = total_for_cat - wave1
			mission_queue.append({"category_id": cat.id, "target": wave1})
			mission_queue.append({"category_id": cat.id, "target": wave2})
		else:
			mission_queue.append({"category_id": cat.id, "target": total_for_cat})

		# Draw rich diverse variants without replacement first!
		var variants: Array[ItemDefinition] = cat.items.duplicate()
		_shuffle_array(variants, rng)
		for k in range(total_for_cat):
			var idef: ItemDefinition = variants[k % variants.size()]
			spawn_pool.append(idef)

	# Shuffle mission queue so wave 1 & wave 2 of split categories are spaced apart
	_shuffle_array(mission_queue, rng)
	level.mission_queue = mission_queue

	# 3. Create organic clutter cluster anchors inside valid PlacementZones
	var zones: Array[PlacementZoneData] = blueprint.zones
	if zones.is_empty():
		var default_z := PlacementZoneData.new()
		default_z.zone_id = &"fallback"
		default_z.polygon = PackedVector2Array([
			Vector2(-320, -180), Vector2(320, -180), Vector2(320, 260), Vector2(-320, 260)
		])
		zones = [default_z]

	var clusters: Array[Dictionary] = []
	var cluster_total: int = maxi(zones.size() * 2, blueprint.cluster_count)
	for ci in range(cluster_total):
		var z: PlacementZoneData = zones[ci % zones.size()] if ci < zones.size() else _pick_weighted_zone(zones, rng)
		var anchor: Vector2 = _random_point_in_polygon(z.polygon, rng)
		clusters.append({
			"zone": z,
			"center": anchor,
			"count": 0,
			"radius": rng.randf_range(115.0, 210.0),
		})

	# 4. Shuffle spawn pool & assign organic layered isometric clutter positions
	# Map each category to its earliest mission rank so earlier missions softly bias higher in stacks
	# while controlled jitter (+/- 2.2 ranks) still creates genuine multi-layer blocking puzzles!
	var cat_first_rank: Dictionary = {}
	for mi in range(mission_queue.size()):
		var cid: StringName = mission_queue[mi]["category_id"]
		if not cat_first_rank.has(cid):
			cat_first_rank[cid] = mi

	var keyed_pool: Array[Dictionary] = []
	for idef in spawn_pool:
		var rank: float = float(cat_first_rank.get(idef.category_id, mission_queue.size() / 2))
		# Higher layer_priority -> placed later -> higher stack_z (closer to top)
		var prio: float = -rank + rng.randf_range(-2.4, 2.4)
		keyed_pool.append({"def": idef, "prio": prio})
	keyed_pool.sort_custom(func(a, b): return a["prio"] < b["prio"])

	var items: Array[OcclusionEngine.SimItem] = []

	for idx in range(keyed_pool.size()):
		var idef: ItemDefinition = keyed_pool[idx]["def"]
		var cl: Dictionary = _pick_cluster_for_category(clusters, idef.category_id, rng)
		var z: PlacementZoneData = cl["zone"]
		var local_stack_idx: int = int(cl["count"])
		cl["count"] = local_stack_idx + 1

		# Spread organically across cluster & zone so stacks are 2-4 layers deep (not 10-layer pancakes)
		var pos: Vector2 = cl["center"]
		var best_pos: Vector2 = cl["center"]
		var best_min_dist: float = -1.0
		var spread: float = float(cl["radius"]) * (0.72 if (local_stack_idx % 3 == 1) else 1.15)
		for _try in range(12):
			var cand: Vector2
			if rng.randf() < 0.30:
				cand = _random_point_in_polygon(z.polygon, rng)
			else:
				var angle: float = rng.randf_range(0.0, TAU)
				var dist: float = sqrt(rng.randf()) * spread
				cand = cl["center"] + Vector2(cos(angle) * dist, sin(angle) * dist * 0.65)
			if not Geometry2D.is_point_in_polygon(cand, z.polygon):
				continue
			# Avoid exact concentric center-on-center stacking (keep slight offset so piles fan out!)
			var min_d: float = 9999.0
			for prev in items:
				var d: float = cand.distance_to(prev.position)
				if d < min_d:
					min_d = d
			# Sweet spot: ~32-70px from nearest neighbor creates natural overlapping stacks!
			var score: float = min_d if min_d < 46.0 else (46.0 + (75.0 - absf(min_d - 52.0)) * 0.2)
			if score > best_min_dist:
				best_min_dist = score
				best_pos = cand
		pos = best_pos

		var sim := OcclusionEngine.SimItem.new()
		sim.uid = idx + 1
		sim.item_def = idef
		sim.category_id = idef.category_id
		sim.position = pos
		sim.elevation_layer = z.elevation_layer
		sim.rotation = deg_to_rad(rng.randf_range(-idef.max_tilt_deg, idef.max_tilt_deg))
		var sc: float = blueprint.clutter_scale * idef.base_scale * rng.randf_range(0.92, 1.08)
		sim.scale = Vector2(sc, sc)
		sim.stack_z = (z.elevation_layer * 1000) + idx * 2
		sim.rebuild_transform()
		items.append(sim)

	level.items = items
	return level


static func _permute_mission_queue(
	orig_queue: Array[Dictionary],
	items: Array[OcclusionEngine.SimItem],
	rng: RandomNumberGenerator
) -> Array[Dictionary]:
	# Bias categories whose items sit on top (low occlusion) earlier in the mission queue!
	var cat_exposure: Dictionary = {}
	var cat_counts: Dictionary = {}
	for s in items:
		cat_exposure[s.category_id] = float(cat_exposure.get(s.category_id, 0.0)) + (1.0 - s.occlusion_ratio)
		cat_counts[s.category_id] = int(cat_counts.get(s.category_id, 0)) + 1

	var scored: Array[Dictionary] = []
	for m in orig_queue:
		var cid: StringName = m["category_id"]
		var avg_exp: float = float(cat_exposure.get(cid, 0.5)) / float(maxi(1, int(cat_counts.get(cid, 1))))
		scored.append({
			"mission": m.duplicate(),
			"score": avg_exp + rng.randf_range(-0.35, 0.35),
		})
	scored.sort_custom(func(a, b): return a["score"] > b["score"])
	var out: Array[Dictionary] = []
	for entry in scored:
		out.append(entry["mission"])
	return out


static func _pick_weighted_zone(zones: Array[PlacementZoneData], rng: RandomNumberGenerator) -> PlacementZoneData:
	var total: float = 0.0
	for z in zones:
		total += maxf(0.1, z.weight)
	var roll: float = rng.randf() * total
	var acc: float = 0.0
	for z in zones:
		acc += maxf(0.1, z.weight)
		if roll <= acc:
			return z
	return zones[0]


static func _pick_cluster_for_category(clusters: Array[Dictionary], cat_id: StringName, rng: RandomNumberGenerator) -> Dictionary:
	# 75% affinity-weighted placement + 25% wind-scattered across any cluster
	if rng.randf() < 0.25:
		return clusters[rng.randi_range(0, clusters.size() - 1)]

	var total_w: float = 0.0
	var weights: PackedFloat32Array = PackedFloat32Array()
	for cl in clusters:
		var z: PlacementZoneData = cl["zone"]
		var aff: float = float(z.category_affinities.get(cat_id, 1.0))
		# Softly balance pile sizes so one cluster doesn't swallow all items
		var crowd_penalty: float = 1.0 / (1.0 + float(cl["count"]) * 0.12)
		var w: float = maxf(0.05, aff * crowd_penalty)
		weights.append(w)
		total_w += w

	var roll: float = rng.randf() * total_w
	var acc: float = 0.0
	for i in range(clusters.size()):
		acc += weights[i]
		if roll <= acc:
			return clusters[i]
	return clusters[0]


static func _random_point_in_polygon(poly: PackedVector2Array, rng: RandomNumberGenerator) -> Vector2:
	if poly.is_empty():
		return Vector2.ZERO
	var min_p := poly[0]
	var max_p := poly[0]
	var centroid := Vector2.ZERO
	for p in poly:
		min_p.x = minf(min_p.x, p.x)
		min_p.y = minf(min_p.y, p.y)
		max_p.x = maxf(max_p.x, p.x)
		max_p.y = maxf(max_p.y, p.y)
		centroid += p
	centroid /= float(poly.size())

	for _i in range(40):
		var cand := Vector2(rng.randf_range(min_p.x, max_p.x), rng.randf_range(min_p.y, max_p.y))
		if Geometry2D.is_point_in_polygon(cand, poly):
			return cand
	return centroid


static func _shuffle_array(arr: Array, rng: RandomNumberGenerator) -> void:
	for i in range(arr.size() - 1, 0, -1):
		var j: int = rng.randi_range(0, i)
		var tmp = arr[i]
		arr[i] = arr[j]
		arr[j] = tmp
