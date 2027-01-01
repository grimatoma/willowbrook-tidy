@tool
extends EditorScript

## EditorScript to bake CategoryDefinition & ItemDefinition .tres files from
## res://assets/sprites/categories/*.png + *.json into res://resources/categories/.
## Run inside Godot Editor via File -> Run (Ctrl+Shift+X).

func _run() -> void:
	var dir := DirAccess.open("res://assets/sprites/categories")
	if dir == null:
		push_error("Could not open res://assets/sprites/categories")
		return

	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://resources/categories"))

	var count := 0
	dir.list_dir_begin()
	var fname := dir.get_next()
	while fname != "":
		if fname.ends_with(".json"):
			var cat_id := fname.get_basename()
			var json_path := "res://assets/sprites/categories/" + fname
			var png_path := "res://assets/sprites/categories/" + cat_id + ".png"
			var sheet: Texture2D = load(png_path)
			if sheet != null:
				var f := FileAccess.open(json_path, FileAccess.READ)
				var parsed = JSON.parse_string(f.get_as_text())
				if typeof(parsed) == TYPE_DICTIONARY and parsed.has("items"):
					var cat := CategoryDefinition.new()
					cat.id = StringName(cat_id)
					cat.display_name = cat_id.capitalize()
					cat.sprite_sheet = sheet
					for mi in parsed["items"]:
						var idef := ItemDefinition.new()
						var idx: int = int(mi.get("index", 0))
						idef.id = StringName("%s_%02d" % [cat_id, idx + 1])
						idef.display_name = String(mi.get("name", "Item"))
						idef.category_id = StringName(cat_id)
						idef.opaque_ratio = float(mi.get("opaque_ratio", 0.5))
						var reg: Array = mi.get("region", [0, 0, 512, 512])
						var atlas := AtlasTexture.new()
						atlas.atlas = sheet
						atlas.region = Rect2(float(reg[0]), float(reg[1]), float(reg[2]), float(reg[3]))
						idef.texture = atlas
						cat.items.append(idef)
					if not cat.items.is_empty():
						cat.icon = cat.items[0].texture
					var save_path := "res://resources/categories/%s.tres" % cat_id
					ResourceSaver.save(cat, save_path)
					count += 1
		fname = dir.get_next()
	dir.list_dir_end()
	print("SheetImporter: Baked %d CategoryDefinition .tres resources." % count)
