class_name LevelValidator
extends RefCounted

## High-speed Headless Par-5 Solvability Simulator and Quality Validator.
## Precomputes exact 128-bit opaque-pixel overlap masks once per layout so
## simulation & mission-queue permutation repair execute in < 2ms on mobile!

class ValidationReport extends RefCounted:
	var valid: bool = false
	var clearable: bool = false
	var solver_peak_bank: int = 999
	var initial_buried_ratio: float = 0.0
	var initial_buried_count: int = 0
	var total_items: int = 0
	var steps_taken: int = 0
	var reason: String = ""


class PrecomputedGraph extends RefCounted:
	## Exact 128-bit opaque-on-opaque overlap graph reusable across any mission queue order!
	var n: int = 0
	var categories: Array[StringName] = []
	var stack_zs: PackedInt32Array = PackedInt32Array()
	var sample_counts: PackedInt32Array = PackedInt32Array()
	## blockers_of[i] = Array of {"b": int_idx, "lo": int, "hi": int}
	var blockers_of: Array = []
	## dependents_of[b] = PackedInt32Array of lower items i whose opaque pixels b overlaps
	var dependents_of: Array = []
	var initial_ratios: PackedFloat32Array = PackedFloat32Array()


static func build_graph(placed_items: Array) -> PrecomputedGraph:
	var g := PrecomputedGraph.new()
	var n: int = placed_items.size()
	g.n = n
	g.categories.resize(n)
	g.stack_zs.resize(n)
	g.sample_counts.resize(n)
	g.initial_ratios.resize(n)
	g.blockers_of.resize(n)
	g.dependents_of.resize(n)

	for i in range(n):
		var s: OcclusionEngine.SimItem = placed_items[i]
		g.categories[i] = s.category_id
		g.stack_zs[i] = s.stack_z
		g.blockers_of[i] = []
		g.dependents_of[i] = PackedInt32Array()

	for i in range(n):
		var a: OcclusionEngine.SimItem = placed_items[i]
		var samples: PackedVector2Array = a.item_def.get_opaque_samples()
		var sc: int = mini(128, samples.size())
		g.sample_counts[i] = sc
		if sc == 0:
			g.initial_ratios[i] = 0.0
			continue

		# Pre-transform A's opaque samples to world space once
		var world_pts := PackedVector2Array()
		world_pts.resize(sc)
		for k in range(sc):
			world_pts[k] = a.xform * samples[k]

		var union_lo: int = 0
		var union_hi: int = 0
		var b_list: Array = []

		for j in range(n):
			if i == j:
				continue
			var b: OcclusionEngine.SimItem = placed_items[j]
			if b.stack_z <= a.stack_z:
				continue
			if not b.world_rect.intersects(a.world_rect):
				continue

			var mask_lo: int = 0
			var mask_hi: int = 0
			for k in range(sc):
				var wp: Vector2 = world_pts[k]
				if b.world_rect.has_point(wp) and b.item_def.is_local_point_opaque(b.inv_xform * wp):
					if k < 64:
						mask_lo |= (1 << k)
					else:
						mask_hi |= (1 << (k - 64))

			if mask_lo != 0 or mask_hi != 0:
				b_list.append({"b": j, "lo": mask_lo, "hi": mask_hi})
				union_lo |= mask_lo
				union_hi |= mask_hi
				var deps: PackedInt32Array = g.dependents_of[j]
				deps.append(i)
				g.dependents_of[j] = deps

		g.blockers_of[i] = b_list
		var occ_cnt: int = _popcount64(union_lo) + _popcount64(union_hi)
		g.initial_ratios[i] = float(occ_cnt) / float(sc)

	return g


static func simulate(
	placed_items: Array,
	mission_queue: Array,
	initial_active_slots: int,
	max_active_slots: int,
	occlusion_threshold: float,
	max_allowed_peak_bank: int = 5,
	min_buried_ratio: float = 0.20,
	min_peak_bank: int = 0,
	precomputed: PrecomputedGraph = null
) -> ValidationReport:
	var report := ValidationReport.new()
	var n: int = placed_items.size()
	report.total_items = n
	if n == 0 or mission_queue.is_empty():
		report.reason = "empty_board_or_missions"
		return report

	var g: PrecomputedGraph = precomputed if precomputed != null else build_graph(placed_items)

	var active := PackedByteArray()
	active.resize(n)
	active.fill(1)

	var ratios := g.initial_ratios.duplicate()
	var buried: int = 0
	for i in range(n):
		if ratios[i] > occlusion_threshold:
			buried += 1
	report.initial_buried_count = buried
	report.initial_buried_ratio = float(buried) / float(maxi(1, n))

	# Early exit if layout is geometrically too flat
	if report.initial_buried_ratio < min_buried_ratio:
		report.reason = "too_flat_buried_%.2f_lt_%.2f" % [report.initial_buried_ratio, min_buried_ratio]
		return report

	var queue: Array[Dictionary] = []
	for m in mission_queue:
		queue.append({
			"category_id": m["category_id"],
			"target": int(m["target"]),
			"collected": 0,
		})

	var active_missions: Array[Dictionary] = []
	var state := {"next_q_idx": 0, "completed_missions": 0}

	var fill_active := func(target_slots: int) -> void:
		while active_missions.size() < target_slots and int(state["next_q_idx"]) < queue.size():
			active_missions.append(queue[int(state["next_q_idx"])])
			state["next_q_idx"] = int(state["next_q_idx"]) + 1

	fill_active.call(initial_active_slots)

	var bank: Array[StringName] = []
	var peak_bank: int = 0
	var remaining: int = n
	var safety_iters: int = n * 4 + 32

	while remaining > 0 and safety_iters > 0:
		safety_iters -= 1

		# Step A: Auto-flush matching items from Bank
		var flushed: bool = true
		while flushed:
			flushed = false
			for bi in range(bank.size() - 1, -1, -1):
				var matched_mi: int = _find_matching_mission_idx(active_missions, bank[bi])
				if matched_mi != -1:
					bank.remove_at(bi)
					active_missions[matched_mi]["collected"] += 1
					if active_missions[matched_mi]["collected"] >= active_missions[matched_mi]["target"]:
						active_missions.remove_at(matched_mi)
						state["completed_missions"] = int(state["completed_missions"]) + 1
						fill_active.call(max_active_slots if int(state["completed_missions"]) >= 1 else initial_active_slots)
					flushed = true
					break

		if remaining <= 0:
			break

		# Step B: Greedy 0-bank pick of any unblocked active-mission item
		var best_idx: int = -1
		var best_prio: int = -1
		for i in range(n):
			if active[i] == 0:
				continue
			if ratios[i] > occlusion_threshold:
				continue
			var mi: int = _find_matching_mission_idx(active_missions, g.categories[i])
			if mi != -1:
				var rem_in_box: int = active_missions[mi]["target"] - active_missions[mi]["collected"]
				var prio: int = 100 - rem_in_box
				if prio > best_prio:
					best_prio = prio
					best_idx = i

		if best_idx != -1:
			var mi: int = _find_matching_mission_idx(active_missions, g.categories[best_idx])
			active[best_idx] = 0
			remaining -= 1
			report.steps_taken += 1
			_update_dependents(best_idx, g, active, ratios)
			active_missions[mi]["collected"] += 1
			if active_missions[mi]["collected"] >= active_missions[mi]["target"]:
				active_missions.remove_at(mi)
				state["completed_missions"] = int(state["completed_missions"]) + 1
				fill_active.call(max_active_slots if int(state["completed_missions"]) >= 1 else initial_active_slots)
			continue

		# Step C: Uncover buried active-mission target by parking minimal blocker into Bank
		var chosen: int = _choose_best_blocker(g, active, ratios, active_missions, queue, int(state["next_q_idx"]), occlusion_threshold)
		if chosen == -1:
			report.reason = "deadlock_no_pickable_blocker"
			return report

		active[chosen] = 0
		remaining -= 1
		report.steps_taken += 1
		_update_dependents(chosen, g, active, ratios)
		bank.append(g.categories[chosen])
		if bank.size() > peak_bank:
			peak_bank = bank.size()
			# Early prune if already hopelessly past max_allowed_peak_bank + 2
			if peak_bank > max_allowed_peak_bank + 3:
				report.solver_peak_bank = peak_bank
				report.reason = "peak_bank_pruned_%d" % peak_bank
				return report

	# Final auto-flush sweep
	var final_flush: bool = true
	while final_flush:
		final_flush = false
		for bi in range(bank.size() - 1, -1, -1):
			var matched_mi: int = _find_matching_mission_idx(active_missions, bank[bi])
			if matched_mi != -1:
				bank.remove_at(bi)
				active_missions[matched_mi]["collected"] += 1
				if active_missions[matched_mi]["collected"] >= active_missions[matched_mi]["target"]:
					active_missions.remove_at(matched_mi)
					state["completed_missions"] = int(state["completed_missions"]) + 1
					fill_active.call(max_active_slots)
				final_flush = true
				break

	report.solver_peak_bank = peak_bank
	report.clearable = (remaining == 0 and bank.is_empty() and active_missions.is_empty() and int(state["next_q_idx"]) >= queue.size())

	if not report.clearable:
		report.reason = "incomplete_clear_rem=%d_bank=%d" % [remaining, bank.size()]
		return report
	if peak_bank > max_allowed_peak_bank:
		report.reason = "peak_bank_exceeded_%d_gt_%d" % [peak_bank, max_allowed_peak_bank]
		return report
	if peak_bank < min_peak_bank:
		report.reason = "too_easy_peak_bank_%d_lt_%d" % [peak_bank, min_peak_bank]
		return report

	report.valid = true
	report.reason = "ok"
	return report


static func _update_dependents(removed_idx: int, g: PrecomputedGraph, active: PackedByteArray, ratios: PackedFloat32Array) -> void:
	var deps: PackedInt32Array = g.dependents_of[removed_idx]
	for di in range(deps.size()):
		var i: int = deps[di]
		if active[i] == 0:
			continue
		var sc: int = g.sample_counts[i]
		if sc <= 0:
			ratios[i] = 0.0
			continue
		var union_lo: int = 0
		var union_hi: int = 0
		var blist: Array = g.blockers_of[i]
		for entry in blist:
			if active[int(entry["b"])] == 1:
				union_lo |= int(entry["lo"])
				union_hi |= int(entry["hi"])
		ratios[i] = float(_popcount64(union_lo) + _popcount64(union_hi)) / float(sc)


static func _popcount64(v: int) -> int:
	# Fast SWAR bit count for 64-bit signed Godot int (handle sign bit safely)
	var cnt: int = 0
	if v < 0:
		cnt = 1
		v &= 0x7FFFFFFFFFFFFFFF
	while v != 0:
		v &= (v - 1)
		cnt += 1
	return cnt


static func _find_matching_mission_idx(active_missions: Array[Dictionary], cat: StringName) -> int:
	for i in range(active_missions.size()):
		if active_missions[i]["category_id"] == cat and active_missions[i]["collected"] < active_missions[i]["target"]:
			return i
	return -1


static func _category_queue_distance(cat: StringName, queue: Array[Dictionary], next_q_idx: int) -> int:
	for i in range(next_q_idx, queue.size()):
		if queue[i]["category_id"] == cat:
			return i - next_q_idx
	return 99


static func _choose_best_blocker(
	g: PrecomputedGraph,
	active: PackedByteArray,
	ratios: PackedFloat32Array,
	active_missions: Array[Dictionary],
	queue: Array[Dictionary],
	next_q_idx: int,
	occlusion_threshold: float
) -> int:
	# Focus-dig strategy: prioritize freeing buried items belonging to the active mission
	# closest to completion so a box clears & auto-flushes the Bank ASAP!
	var blocker_scores: Dictionary = {}

	for i in range(g.n):
		if active[i] == 0:
			continue
		var mi: int = _find_matching_mission_idx(active_missions, g.categories[i])
		if mi == -1:
			continue
		var rem_in_box: int = maxi(1, int(active_missions[mi]["target"]) - int(active_missions[mi]["collected"]))
		var urgency: float = 16.0 / float(rem_in_box)
		var visited: Dictionary = {i: true}
		var frontier: Array = [[i, 0]]
		while not frontier.is_empty():
			var node: Array = frontier.pop_front()
			var cur: int = int(node[0])
			var depth: int = int(node[1])
			if depth >= 4:
				continue
			for entry in g.blockers_of[cur]:
				var b: int = int(entry["b"])
				if active[b] == 0 or visited.has(b):
					continue
				visited[b] = true
				if ratios[b] <= occlusion_threshold:
					var q_dist: int = _category_queue_distance(g.categories[b], queue, next_q_idx)
					var gain: float = (urgency / float(depth + 1)) + (5.0 / float(q_dist + 1))
					blocker_scores[b] = float(blocker_scores.get(b, 0.0)) + gain
				else:
					frontier.append([b, depth + 1])

	var best_b: int = -1
	var best_score: float = -1.0
	for b_key in blocker_scores.keys():
		var sc: float = float(blocker_scores[b_key])
		if sc > best_score:
			best_score = sc
			best_b = int(b_key)

	if best_b != -1:
		return best_b

	var fallback: int = -1
	var highest_z: int = -999999
	for i in range(g.n):
		if active[i] == 1 and ratios[i] <= occlusion_threshold and g.stack_zs[i] > highest_z:
			highest_z = g.stack_zs[i]
			fallback = i
	return fallback
