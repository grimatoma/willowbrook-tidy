extends Node

## Central catalog of all 18 semantic categories (loaded from 2048x2048 category sprite sheets)
## and the 3 story-driven isometric town diorama blueprints.

const PAR_BANK_SLOTS := 5

var categories: Dictionary = {} # StringName -> CategoryDefinition
var scenes: Array[SceneBlueprint] = []
var current_scene_index: int = 0
var seed_override: int = -1 # -1 means use blueprint.default_seed
var rush_mode: bool = false

var _initialized: bool = false


func _ready() -> void:
	ensure_initialized()


func ensure_initialized() -> void:
	if _initialized:
		return
	_initialized = true
	_load_all_categories()
	_build_scene_blueprints()


func get_current_blueprint() -> SceneBlueprint:
	ensure_initialized()
	return scenes[clampi(current_scene_index, 0, scenes.size() - 1)]


func get_category(cat_id: StringName) -> CategoryDefinition:
	ensure_initialized()
	return categories.get(cat_id, null)


static func format_golf_score(par_score: int) -> String:
	if par_score == 0:
		return "E"
	elif par_score > 0:
		return "+%d" % par_score
	else:
		return "%d" % par_score


static func get_golf_tier_name(par_score: int) -> String:
	if par_score <= -5:
		return "Spotless Condor!"
	elif par_score <= -3:
		return "Albatross!"
	elif par_score == -2:
		return "Eagle!"
	elif par_score == -1:
		return "Birdie!"
	elif par_score == 0:
		return "Even Par"
	elif par_score == 1:
		return "Bogey (+1)"
	elif par_score == 2:
		return "Double Bogey (+2)"
	else:
		return "+%d Over Par" % par_score


static func format_time(seconds: float) -> String:
	var total_s: int = maxi(0, int(seconds))
	var mins: int = total_s / 60
	var secs: int = total_s % 60
	return "%d:%02d" % [mins, secs]


static func load_texture_safe(res_path: String) -> Texture2D:
	if ResourceLoader.exists(res_path):
		var res = load(res_path)
		if res is Texture2D:
			return res
	var abs_path: String = ProjectSettings.globalize_path(res_path)
	if FileAccess.file_exists(abs_path):
		var img := Image.new()
		if img.load(abs_path) == OK:
			return ImageTexture.create_from_image(img)
	return null


func _load_all_categories() -> void:
	var defs: Array[Dictionary] = [
		{
			"id": &"hair_styling",
			"name": "Hair Styling",
			"hint": "Dryers, curlers, brushes, combs, clips, rollers & salon gear",
			"color": Color("#E88AA4"),
			"exclusive": [&"gardening_tools"],
			"scale": 1.0,
			"tilt": 24.0,
		},
		{
			"id": &"nail_care",
			"name": "Nail Care",
			"hint": "Nail polish bottles of all shapes, files, clippers, UV lamp & manicure tools",
			"color": Color("#F08C7D"),
			"exclusive": [],
			"scale": 0.90,
			"tilt": 16.0,
		},
		{
			"id": &"makeup_vanity",
			"name": "Makeup & Vanity",
			"hint": "Lipsticks, palettes, mirrors, brushes, perfume & vanity essentials",
			"color": Color("#C98BDB"),
			"exclusive": [],
			"scale": 0.92,
			"tilt": 20.0,
		},
		{
			"id": &"potted_plants",
			"name": "Potted Plants",
			"hint": "Succulents, flower pots, bouquets, bonsai, ferns & watering cans",
			"color": Color("#6FB37A"),
			"exclusive": [&"gardening_tools"],
			"scale": 1.05,
			"tilt": 10.0,
		},
		{
			"id": &"tea_cups",
			"name": "Tea & Cups",
			"hint": "Teacups, teapots, mugs, saucers, tea tins, kettles & honey jars",
			"color": Color("#6FAED6"),
			"exclusive": [&"coffee_gear"],
			"scale": 0.96,
			"tilt": 10.0,
		},
		{
			"id": &"baked_goods",
			"name": "Baked Goods",
			"hint": "Croissants, cupcakes, loaves, pastries, donuts, pies & cookies",
			"color": Color("#E39D52"),
			"exclusive": [],
			"scale": 0.95,
			"tilt": 20.0,
		},
		{
			"id": &"baking_tools",
			"name": "Baking Tools",
			"hint": "Rolling pins, whisks, spatulas, tins, bowls, scales & oven mitts",
			"color": Color("#D9765F"),
			"exclusive": [],
			"scale": 1.04,
			"tilt": 24.0,
		},
		{
			"id": &"coffee_gear",
			"name": "Coffee Gear",
			"hint": "Portafilters, French presses, moka pots, kettles, grinders & coffee cups",
			"color": Color("#9A6B4C"),
			"exclusive": [&"tea_cups"],
			"scale": 1.0,
			"tilt": 12.0,
		},
		{
			"id": &"fresh_fruit",
			"name": "Fresh Fruit",
			"hint": "Orchard apples, bananas, berries, citrus, grapes, peaches & melons",
			"color": Color("#E56B6F"),
			"exclusive": [],
			"scale": 0.92,
			"tilt": 18.0,
		},
		{
			"id": &"gift_ribbons",
			"name": "Gifts & Ribbons",
			"hint": "Wrapped boxes, ribbons, bows, gift bags, twine, tags & wax seals",
			"color": Color("#E07BA6"),
			"exclusive": [],
			"scale": 0.96,
			"tilt": 18.0,
		},
		{
			"id": &"picnic_linens",
			"name": "Picnic & Linens",
			"hint": "Baskets, folded napkins, blankets, aprons, thermos & market totes",
			"color": Color("#63A89C"),
			"exclusive": [],
			"scale": 1.08,
			"tilt": 16.0,
		},
		{
			"id": &"art_stationery",
			"name": "Art & Stationery",
			"hint": "Pens, paintbrushes, watercolors, pencils, sketchbooks, rulers & ink",
			"color": Color("#5C8FD6"),
			"exclusive": [],
			"scale": 0.95,
			"tilt": 26.0,
		},
		{
			"id": &"toys_plushies",
			"name": "Toys & Plushies",
			"hint": "Teddy bears, wooden trains, ducks, sailboats, yo-yos & vintage toys",
			"color": Color("#F0B44C"),
			"exclusive": [],
			"scale": 1.02,
			"tilt": 14.0,
		},
		{
			"id": &"gardening_tools",
			"name": "Gardening Tools",
			"hint": "Trowels, pruning shears, gloves, seed packets, rakes & plant misters",
			"color": Color("#6BA368"),
			"exclusive": [&"potted_plants", &"hair_styling"],
			"scale": 1.02,
			"tilt": 24.0,
		},
		{
			"id": &"hats_accessories",
			"name": "Hats & Style",
			"hint": "Sun hats, beanies, berets, scarves, sunglasses, satchels & watches",
			"color": Color("#B87D63"),
			"exclusive": [],
			"scale": 1.04,
			"tilt": 18.0,
		},
		{
			"id": &"musical_instruments",
			"name": "Music Gear",
			"hint": "Ukuleles, tambourines, flutes, drums, maracas, bells & accordions",
			"color": Color("#D48948"),
			"exclusive": [],
			"scale": 1.04,
			"tilt": 22.0,
		},
		{
			"id": &"lanterns_lighting",
			"name": "Lanterns & Lights",
			"hint": "Paper lanterns, oil lamps, candles, fairy lights, flashlights & matches",
			"color": Color("#EB9E3E"),
			"exclusive": [],
			"scale": 1.0,
			"tilt": 10.0,
		},
		{
			"id": &"books_scrolls",
			"name": "Books & Scrolls",
			"hint": "Hardcover tomes, novels, scrolls, journals, atlases, letters & diaries",
			"color": Color("#5D9E8A"),
			"exclusive": [],
			"scale": 1.02,
			"tilt": 22.0,
		},
	]

	for d in defs:
		var cid: StringName = d["id"]
		var cat := CategoryDefinition.new()
		cat.id = cid
		cat.display_name = d["name"]
		cat.hint_description = d["hint"]
		cat.accent_color = d["color"]
		for ex in d["exclusive"]:
			cat.exclusive_with.append(ex)

		var png_path := "res://assets/sprites/categories/%s.png" % String(cid)
		var json_path := "res://assets/sprites/categories/%s.json" % String(cid)
		var sheet_tex := load_texture_safe(png_path)
		cat.sprite_sheet = sheet_tex

		var manifest_items: Array = _load_json_items(json_path)
		if sheet_tex != null and not manifest_items.is_empty():
			# Extract full sheet Image ONCE per category instead of 16x per AtlasTexture!
			var sheet_img: Image = sheet_tex.get_image()
			if sheet_img != null and sheet_img.is_compressed():
				sheet_img.decompress()
			for mi in manifest_items:
				var idef := ItemDefinition.new()
				var idx: int = int(mi.get("index", 0))
				idef.id = StringName("%s_%02d" % [String(cid), idx + 1])
				idef.display_name = String(mi.get("name", "Item %d" % (idx + 1)))
				idef.category_id = cid
				idef.base_scale = float(d["scale"])
				idef.max_tilt_deg = float(d["tilt"])
				idef.opaque_ratio = float(mi.get("opaque_ratio", 0.5))
				idef.is_bulky_blocker = idef.opaque_ratio >= 0.52

				var reg: Array = mi.get("region", [0, 0, 512, 512])
				var region_rect := Rect2i(int(reg[0]), int(reg[1]), int(reg[2]), int(reg[3]))
				var atlas := AtlasTexture.new()
				atlas.atlas = sheet_tex
				atlas.region = Rect2(region_rect)
				idef.texture = atlas
				if sheet_img != null and not sheet_img.is_empty():
					idef.build_mask_from_image(sheet_img.get_region(region_rect))
				cat.items.append(idef)

			if not cat.items.is_empty():
				cat.icon = cat.items[0].texture

		categories[cid] = cat


func _load_json_items(res_path: String) -> Array:
	var path_to_open: String = res_path
	if not FileAccess.file_exists(path_to_open):
		path_to_open = ProjectSettings.globalize_path(res_path)
	if not FileAccess.file_exists(path_to_open):
		return []
	var f := FileAccess.open(path_to_open, FileAccess.READ)
	if f == null:
		return []
	var parsed = JSON.parse_string(f.get_as_text())
	if typeof(parsed) == TYPE_DICTIONARY and parsed.has("items"):
		return parsed["items"]
	return []


func _make_zone(
	zid: StringName,
	norm_pts: Array,
	world_size: Vector2,
	elevation: int,
	weight: float,
	affinities: Dictionary = {}
) -> PlacementZoneData:
	var z := PlacementZoneData.new()
	z.zone_id = zid
	z.elevation_layer = elevation
	z.weight = weight
	z.category_affinities = affinities
	var half := world_size * 0.5
	var poly := PackedVector2Array()
	for p in norm_pts:
		poly.append(Vector2(float(p[0]) * world_size.x - half.x, float(p[1]) * world_size.y - half.y))
	z.polygon = poly
	return z


func _build_scene_blueprints() -> void:
	scenes.clear()

	# ---------------------------------------------------------
	# SCENE 1: Mina's Beauty Parlor & Courtyard (5 Categories)
	# ---------------------------------------------------------
	var s1 := SceneBlueprint.new()
	s1.scene_id = &"scene_1"
	s1.scene_index = 0
	s1.title = "Mina's Beauty Parlor"
	s1.subtitle = "Chapter 1 • Courtyard Cleanup"
	s1.shopkeeper_name = "Mina"
	s1.default_seed = 1042
	s1.diorama_texture_path = "res://assets/dioramas/scene1_parlor.png"
	s1.diorama_world_size = Vector2(1380, 1380)
	s1.map_pin_normalized = Vector2(0.28, 0.58)
	s1.category_ids = PackedStringArray([
		"hair_styling", "nail_care", "makeup_vanity", "potted_plants", "tea_cups"
	])
	s1.target_item_count = 46
	s1.initial_active_missions = 2
	s1.max_active_missions = 3
	s1.par_time_seconds = 150.0
	s1.min_buried_ratio = 0.24
	s1.max_solver_peak_bank = 4
	s1.min_solver_peak_bank = 0
	s1.clutter_scale = 0.215
	s1.cluster_count = 8
	s1.zones = [
		_make_zone(&"courtyard_main",
			[[0.34, 0.59], [0.64, 0.46], [0.80, 0.56], [0.50, 0.70]],
			s1.diorama_world_size, 0, 2.8,
			{&"potted_plants": 1.6, &"tea_cups": 1.4, &"hair_styling": 1.2}),
		_make_zone(&"courtyard_left",
			[[0.23, 0.55], [0.32, 0.52], [0.43, 0.61], [0.33, 0.65]],
			s1.diorama_world_size, 0, 1.1,
			{&"potted_plants": 2.0, &"tea_cups": 1.3}),
		_make_zone(&"salon_porch",
			[[0.36, 0.52], [0.56, 0.43], [0.60, 0.46], [0.40, 0.56]],
			s1.diorama_world_size, 1, 1.5,
			{&"hair_styling": 2.5, &"nail_care": 2.4, &"makeup_vanity": 2.2}),
	]
	s1.intro_dialogue = [
		{"speaker": "Mayor Fern", "text": "Pip! Last night's autumn gust blew straight through Willowbrook right before the festival!"},
		{"speaker": "Mina", "text": "My entire salon burst onto the courtyard—hair dryers, nail polishes, teacups, all tangled in piles!"},
		{"speaker": "Mina", "text": "Match items to my sorting boxes at the top. If something is buried, park the top blocker in your 5-slot Bank!"},
	]
	s1.midpoint_toast = "Mina: \"Ooh, I can finally see my cobblestone tiles again!\""
	s1.outro_dialogue = [
		{"speaker": "Mina", "text": "Spotless!! Every curler and nail polish bottle back in its rightful box!"},
		{"speaker": "Mayor Fern", "text": "Splendid work, Pip! Baker Bram is waving from the corner terrace—let's hurry over!"},
	]
	scenes.append(s1)

	# ---------------------------------------------------------
	# SCENE 2: Bram's Corner Bakery & Terrace (7 Categories)
	# ---------------------------------------------------------
	var s2 := SceneBlueprint.new()
	s2.scene_id = &"scene_2"
	s2.scene_index = 1
	s2.title = "Bram's Corner Bakery"
	s2.subtitle = "Chapter 2 • Café Terrace Chaos"
	s2.shopkeeper_name = "Bram"
	s2.default_seed = 2088
	s2.diorama_texture_path = "res://assets/dioramas/scene2_bakery.png"
	s2.diorama_world_size = Vector2(1680, 1260)
	s2.map_pin_normalized = Vector2(0.72, 0.50)
	s2.category_ids = PackedStringArray([
		"baked_goods", "baking_tools", "coffee_gear", "fresh_fruit",
		"gift_ribbons", "picnic_linens", "potted_plants"
	])
	s2.target_item_count = 74
	s2.initial_active_missions = 3
	s2.max_active_missions = 3
	s2.par_time_seconds = 240.0
	s2.min_buried_ratio = 0.30
	s2.max_solver_peak_bank = 5
	s2.min_solver_peak_bank = 1
	s2.clutter_scale = 0.195
	s2.cluster_count = 12
	s2.zones = [
		_make_zone(&"terrace_left",
			[[0.20, 0.55], [0.35, 0.49], [0.47, 0.61], [0.33, 0.69]],
			s2.diorama_world_size, 0, 1.8,
			{&"coffee_gear": 2.2, &"baked_goods": 1.8, &"picnic_linens": 1.5}),
		_make_zone(&"terrace_center",
			[[0.36, 0.62], [0.56, 0.53], [0.69, 0.64], [0.50, 0.79]],
			s2.diorama_world_size, 0, 2.5,
			{&"baked_goods": 2.0, &"fresh_fruit": 1.8, &"gift_ribbons": 1.8}),
		_make_zone(&"terrace_right",
			[[0.55, 0.54], [0.69, 0.47], [0.81, 0.58], [0.67, 0.67]],
			s2.diorama_world_size, 0, 1.8,
			{&"potted_plants": 2.0, &"picnic_linens": 1.8, &"baking_tools": 1.6}),
		_make_zone(&"counter_ledge",
			[[0.30, 0.46], [0.42, 0.52], [0.45, 0.50], [0.33, 0.44]],
			s2.diorama_world_size, 1, 1.0,
			{&"baking_tools": 2.6, &"coffee_gear": 2.4, &"baked_goods": 2.0}),
	]
	s2.intro_dialogue = [
		{"speaker": "Bram", "text": "Oh, Pip, thank goodness! The wind knocked over every pastry tray and coffee crate on the terrace!"},
		{"speaker": "Bram", "text": "There's more ground to pan across here—keep an eye on your Bank Par score as you dig through the piles!"},
	]
	s2.midpoint_toast = "Bram: \"That's the rhythm! Half the terrace is already gleaming!\""
	s2.outro_dialogue = [
		{"speaker": "Bram", "text": "Fresh croissants sorted, espresso gear saved, and not a crumb out of place!"},
		{"speaker": "Mayor Fern", "text": "Only one block left—Willowbrook Market Square! Clear the plaza and we can light the festival lanterns!"},
	]
	scenes.append(s2)

	# ---------------------------------------------------------
	# SCENE 3: Willowbrook Market Square (8-9 Categories Finale)
	# ---------------------------------------------------------
	var s3 := SceneBlueprint.new()
	s3.scene_id = &"scene_3"
	s3.scene_index = 2
	s3.title = "Willowbrook Market Square"
	s3.subtitle = "Chapter 3 • Festival Plaza Finale"
	s3.shopkeeper_name = "Mayor Fern"
	s3.default_seed = 3133
	s3.diorama_texture_path = "res://assets/dioramas/scene3_square.png"
	s3.diorama_world_size = Vector2(2100, 1180)
	s3.map_pin_normalized = Vector2(0.50, 0.30)
	# Note: gardening_tools & hair_styling are exclusive, so we use 8 clean non-overlapping categories!
	s3.category_ids = PackedStringArray([
		"art_stationery", "toys_plushies", "gardening_tools", "hats_accessories",
		"musical_instruments", "lanterns_lighting", "books_scrolls", "baked_goods"
	])
	s3.target_item_count = 104
	s3.initial_active_missions = 3
	s3.max_active_missions = 3
	s3.par_time_seconds = 330.0
	s3.min_buried_ratio = 0.34
	s3.max_solver_peak_bank = 5
	s3.min_solver_peak_bank = 1
	s3.clutter_scale = 0.185
	s3.cluster_count = 16
	s3.zones = [
		_make_zone(&"plaza_south_main",
			[[0.22, 0.59], [0.50, 0.44], [0.79, 0.59], [0.50, 0.83]],
			s3.diorama_world_size, 0, 3.6,
			{&"toys_plushies": 1.7, &"musical_instruments": 1.7, &"hats_accessories": 1.6, &"lanterns_lighting": 1.6}),
		_make_zone(&"plaza_west_stalls",
			[[0.23, 0.55], [0.44, 0.42], [0.51, 0.46], [0.33, 0.60]],
			s3.diorama_world_size, 0, 1.8,
			{&"art_stationery": 2.3, &"books_scrolls": 2.2, &"gardening_tools": 2.0}),
		_make_zone(&"plaza_east_stall",
			[[0.61, 0.45], [0.69, 0.42], [0.80, 0.55], [0.71, 0.60]],
			s3.diorama_world_size, 0, 1.6,
			{&"baked_goods": 2.4, &"lanterns_lighting": 2.0, &"hats_accessories": 1.8}),
		_make_zone(&"west_counter",
			[[0.22, 0.46], [0.29, 0.41], [0.31, 0.44], [0.24, 0.49]],
			s3.diorama_world_size, 1, 0.8,
			{&"gardening_tools": 2.5, &"art_stationery": 2.0}),
		_make_zone(&"east_counter",
			[[0.70, 0.42], [0.77, 0.48], [0.75, 0.50], [0.68, 0.44]],
			s3.diorama_world_size, 1, 0.8,
			{&"baked_goods": 2.5, &"books_scrolls": 2.0}),
	]
	s3.intro_dialogue = [
		{"speaker": "Mayor Fern", "text": "Here it is—Willowbrook Market Square! Every festival stall's wares collided right across the cobblestones."},
		{"speaker": "Mayor Fern", "text": "Pinch to zoom in on tight stacks, pan wide across the plaza, and bring Willowbrook back to life!"},
	]
	s3.midpoint_toast = "Mayor Fern: \"The fountain sparkles again—keep going, Pip!\""
	s3.outro_dialogue = [
		{"speaker": "Mayor Fern", "text": "You did it, Pip!! Willowbrook has never looked tidier—let the Autumn Market Festival begin!"},
		{"speaker": "Mina & Bram", "text": "Thank you for saving the town! Try replaying any scene with a fresh shuffle to chase an Eagle or Albatross score!"},
	]
	scenes.append(s3)
