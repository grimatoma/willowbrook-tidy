extends SceneTree

## Headless automated verification suite for Willowbrook Tidy MVP.
## Run via: Godot_v4.6.2-stable_win64.exe --headless --path . --script res://tools/verify_mvp.gd

var _failures: int = 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("  [PASS] ", msg)
	else:
		_failures += 1
		printerr("  [FAIL] ", msg)


func _initialize() -> void:
	_run_suite.call_deferred()


func _run_suite() -> void:
	await process_frame
	print("=== WILLOWBROOK TIDY — MVP VERIFICATION SUITE ===")
	var gm := root.get_node("GameManager")
	gm.ensure_initialized()

	_test_catalog_and_sheets(gm)
	_test_true_opaque_pixel_occlusion()
	_test_golf_par_bank()
	_test_procgen_and_par5_validator(gm)
	await _test_scene_smoke_load()

	print("=================================================")
	if _failures == 0:
		print("ALL VERIFICATION CHECKS PASSED (0 failures)!")
		quit(0)
	else:
		printerr("VERIFICATION FAILED WITH %d FAILURE(S)." % _failures)
		quit(1)


func _test_catalog_and_sheets(gm: Node) -> void:
	print("\n[1] Testing Category Catalog & 18 Sprite Sheets...")
	_assert(gm.categories.size() == 18, "Loaded 18 semantic categories (got %d)" % gm.categories.size())
	var total_items := 0
	var all_have_16 := true
	for cid in gm.categories.keys():
		var cat: CategoryDefinition = gm.categories[cid]
		if cat.items.size() != 16:
			all_have_16 = false
			printerr("    Category %s has %d items" % [cid, cat.items.size()])
		total_items += cat.items.size()
	_assert(all_have_16 and total_items == 288, "All 18 sheets sliced into 16 items each (total=%d)" % total_items)
	_assert(gm.scenes.size() == 3, "Configured 3 story-driven isometric town scenes")


func _test_true_opaque_pixel_occlusion() -> void:
	print("\n[2] Testing True Opaque-Pixel Occlusion (Ignoring Sprite Squares)...")
	# Create a 64x64 sprite where ONLY the bottom-left 32x32 quadrant is opaque (L-corner / thin block)
	var img_a := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	img_a.fill(Color(0, 0, 0, 0))
	for y in range(32, 64):
		for x in range(0, 32):
			img_a.set_pixel(x, y, Color(1, 0, 0, 1))
	var tex_a := ImageTexture.create_from_image(img_a)

	# Create a 64x64 sprite where ONLY the top-right 32x32 quadrant is opaque
	var img_b := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	img_b.fill(Color(0, 0, 0, 0))
	for y in range(0, 32):
		for x in range(32, 64):
			img_b.set_pixel(x, y, Color(0, 0, 1, 1))
	var tex_b := ImageTexture.create_from_image(img_b)

	var def_a := ItemDefinition.new()
	def_a.id = &"test_a"
	def_a.texture = tex_a
	var def_b := ItemDefinition.new()
	def_b.id = &"test_b"
	def_b.texture = tex_b

	# Place A and B at the EXACT SAME world position (100% overlapping bounding squares, 0% overlapping opaque pixels!)
	var sim_a := OcclusionEngine.SimItem.new()
	sim_a.uid = 1
	sim_a.item_def = def_a
	sim_a.position = Vector2.ZERO
	sim_a.stack_z = 1
	sim_a.rebuild_transform()

	var sim_b := OcclusionEngine.SimItem.new()
	sim_b.uid = 2
	sim_b.item_def = def_b
	sim_b.position = Vector2.ZERO
	sim_b.stack_z = 2
	sim_b.rebuild_transform()

	OcclusionEngine.recompute_all([sim_a, sim_b])
	_assert(
		sim_a.occlusion_ratio == 0.0,
		"100%% overlapping sprite squares with non-touching opaque pixels report 0.0%% occlusion (got %.3f)" % sim_a.occlusion_ratio
	)

	# Now shift B so its top-right opaque 32x32 block covers EXACTLY HALF (16x32) of A's bottom-left 32x32 block
	# A opaque is local x:[-32, 0), y:[0, 32). B opaque is local x:[0, 32), y:[-32, 0).
	# Placing B at (-16, +32) maps B opaque to world x:[-16, 16), y:[0, 32) -> covers right half (50%) of A's opaque pixels!
	sim_b.position = Vector2(-16, 32)
	sim_b.rebuild_transform()
	OcclusionEngine.recompute_all([sim_a, sim_b])
	_assert(
		absf(sim_a.occlusion_ratio - 0.50) < 0.06,
		"Half opaque-pixel coverage reports ~50%% occlusion (got %.1f%%)" % (sim_a.occlusion_ratio * 100.0)
	)


func _test_golf_par_bank() -> void:
	print("\n[3] Testing Infinitely Expandable Concurrent Golf-Par Bank...")
	var bank := BankManager.new()
	_assert(bank.get_par_score() == -5, "Empty bank starts at -5 (got %d)" % bank.get_par_score())

	var dummy_cat := &"hair_styling"
	var dummy_def := ItemDefinition.new()
	dummy_def.category_id = dummy_cat

	for _i in range(3):
		bank.add_item(dummy_def)
	_assert(bank.peak_concurrent == 3 and bank.get_par_score() == -2, "3 concurrent -> -2 Eagle (got %d)" % bank.get_par_score())

	# Pop 2 items -> current = 1, peak stays 3 (-2)
	bank.pop_matching_one(dummy_cat)
	bank.pop_matching_one(dummy_cat)
	_assert(bank.items.size() == 1 and bank.get_par_score() == -2, "Popping preserves Peak Concurrent -2")

	# Expand past 5 up to 7 concurrent slots -> +2 Double Bogey (never blocks or fails!)
	for _i in range(6):
		bank.add_item(dummy_def)
	_assert(bank.items.size() == 7 and bank.get_par_score() == 2, "Infinite expansion to 7 concurrent -> +2 Double Bogey (got +%d)" % bank.get_par_score())
	bank.free()


func _test_procgen_and_par5_validator(gm: Node) -> void:
	print("\n[4] Stress-Testing Procedural Generator & Par-5 Validator (15 seeds x 3 scenes = 45 layouts @ 30% occlusion)...")
	var seeds_per_scene := 15
	for bp in gm.scenes:
		var passed_par5 := 0
		var clearable_all := 0
		var total_ms := 0
		var avg_buried := 0.0
		var max_peak_seen := 0
		for si in range(seeds_per_scene):
			var seed_val: int = bp.default_seed + si * 101
			var t0 := Time.get_ticks_msec()
			var lvl := ClutterGenerator.generate_validated_level(bp, gm.categories, seed_val, 0.30, 35)
			total_ms += Time.get_ticks_msec() - t0
			if lvl != null and lvl.report != null:
				if lvl.report.clearable:
					clearable_all += 1
				if lvl.report.clearable and lvl.report.solver_peak_bank <= 5:
					passed_par5 += 1
				avg_buried += lvl.report.initial_buried_ratio
				max_peak_seen = maxi(max_peak_seen, lvl.report.solver_peak_bank)

		var avg_ms := float(total_ms) / float(seeds_per_scene)
		avg_buried /= float(seeds_per_scene)
		_assert(
			clearable_all == seeds_per_scene and passed_par5 == seeds_per_scene,
			"%s: %d/%d clearable & Par-5 solvable (max peak=%d, avg buried=%.0f%%, avg gen=%.1fms)" % [
				bp.title, passed_par5, seeds_per_scene, max_peak_seen, avg_buried * 100.0, avg_ms
			]
		)


func _test_scene_smoke_load() -> void:
	print("\n[5] Smoke-Testing Main, TownMap & Gameplay Scenes (All 3 Chapters)...")
	var main_ps: PackedScene = load("res://scenes/main.tscn")
	_assert(main_ps != null, "Loaded res://scenes/main.tscn cleanly")
	if main_ps != null:
		var main_inst := main_ps.instantiate()
		root.add_child(main_inst)
		await process_frame
		_assert(main_inst.get_child_count() >= 1, "Main routed cleanly to TownMapScreen")
		main_inst.queue_free()
		await process_frame

	var gp_ps: PackedScene = load("res://scenes/gameplay.tscn")
	_assert(gp_ps != null, "Loaded res://scenes/gameplay.tscn cleanly")
	if gp_ps != null:
		var gp_inst := gp_ps.instantiate()
		root.add_child(gp_inst)
		await process_frame
		for idx in range(3):
			if idx > 0:
				gp_inst.start_scene(idx, -1, true)
				await process_frame
			var lvl = gp_inst.generated_level
			var ok: bool = (lvl != null and lvl.report != null and lvl.report.clearable and lvl.report.solver_peak_bank <= 5)
			var detail: String = "null" if lvl == null else ("items=%d peak=%d/5 buried=%d%%" % [
				lvl.items.size(), lvl.report.solver_peak_bank, int(round(lvl.report.initial_buried_ratio * 100.0))
			])
			_assert(ok, "GameplayScreen booted Chapter %d live (%s)" % [idx + 1, detail])
		gp_inst.queue_free()
		await process_frame
