class_name TownMapScreen
extends Control

## Illustrated isometric Town Map Hub allowing players to launch Chapters 1–3,
## track restoration progress & Golf-Par medals, or toggle Unlock All for demo testing.

signal scene_selected(scene_index: int)

var _map_rect: TextureRect
var _pins_layer: Control
var _progress_label: Label
var _unlock_all: bool = false
var _unlock_btn: Button
var _pin_buttons: Array[Control] = []


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	_build_ui()
	refresh_map()


func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color("#F9E7CE")
	bg.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	add_child(bg)

	_map_rect = TextureRect.new()
	_map_rect.texture = GameManager.load_texture_safe("res://assets/dioramas/town_map.png")
	_map_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_map_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_map_rect.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	add_child(_map_rect)

	_pins_layer = Control.new()
	_pins_layer.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	_pins_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_pins_layer)

	# Top Title Ribbon
	var top_margin := MarginContainer.new()
	top_margin.set_anchors_and_offsets_preset(PRESET_TOP_WIDE)
	top_margin.add_theme_constant_override("margin_top", 54)
	top_margin.add_theme_constant_override("margin_left", 36)
	top_margin.add_theme_constant_override("margin_right", 36)
	add_child(top_margin)

	var title_card := PanelContainer.new()
	title_card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 28, 5, 8))
	top_margin.add_child(title_card)

	var t_pad := MarginContainer.new()
	t_pad.add_theme_constant_override("margin_top", 20)
	t_pad.add_theme_constant_override("margin_bottom", 20)
	t_pad.add_theme_constant_override("margin_left", 28)
	t_pad.add_theme_constant_override("margin_right", 28)
	title_card.add_child(t_pad)

	var t_vbox := VBoxContainer.new()
	t_vbox.add_theme_constant_override("separation", 6)
	t_pad.add_child(t_vbox)

	var title_lbl := Label.new()
	title_lbl.text = "WILLOWBROOK TIDY"
	title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title_lbl.add_theme_font_size_override("font_size", 46)
	title_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	t_vbox.add_child(title_lbl)

	_progress_label = Label.new()
	_progress_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_progress_label.add_theme_font_size_override("font_size", 24)
	_progress_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	t_vbox.add_child(_progress_label)

	# Bottom Demo Controls Bar
	var bot_margin := MarginContainer.new()
	bot_margin.set_anchors_and_offsets_preset(PRESET_BOTTOM_WIDE)
	bot_margin.grow_vertical = Control.GROW_DIRECTION_BEGIN
	bot_margin.add_theme_constant_override("margin_bottom", 46)
	bot_margin.add_theme_constant_override("margin_left", 36)
	bot_margin.add_theme_constant_override("margin_right", 36)
	add_child(bot_margin)

	var bot_hbox := HBoxContainer.new()
	bot_hbox.alignment = BoxContainer.ALIGNMENT_CENTER
	bot_hbox.add_theme_constant_override("separation", 18)
	bot_margin.add_child(bot_hbox)

	_unlock_btn = Button.new()
	_unlock_btn.text = "Unlock All Chapters (Demo)"
	_unlock_btn.custom_minimum_size = Vector2(440, 74)
	UIThemeHelper.style_button(_unlock_btn, UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 20, 24)
	_unlock_btn.pressed.connect(_on_toggle_unlock_all)
	bot_hbox.add_child(_unlock_btn)

	var reset_btn := Button.new()
	reset_btn.text = "Reset Save"
	reset_btn.custom_minimum_size = Vector2(210, 74)
	UIThemeHelper.style_button(reset_btn, Color("#DFC8B0"), UIThemeHelper.COL_BROWN, 20, 24)
	reset_btn.pressed.connect(_on_reset_save)
	bot_hbox.add_child(reset_btn)


func refresh_map() -> void:
	GameManager.ensure_initialized()
	for c in _pins_layer.get_children():
		c.queue_free()
	_pin_buttons.clear()

	var cleared_count: int = 0
	for bp in GameManager.scenes:
		if SaveManager.is_scene_completed(String(bp.scene_id)):
			cleared_count += 1

	_progress_label.text = "Autumn Festival Prep • %d / %d Town Blocks Restored" % [cleared_count, GameManager.scenes.size()]
	_unlock_btn.text = "All Chapters Unlocked ✓" if _unlock_all else "Unlock All Chapters (Demo)"

	for i in range(GameManager.scenes.size()):
		var bp: SceneBlueprint = GameManager.scenes[i]
		var unlocked: bool = _unlock_all or SaveManager.is_scene_unlocked(i)
		var rec: Dictionary = SaveManager.get_scene_record(String(bp.scene_id))
		var completed: bool = bool(rec.get("completed", false))

		var pin_card := PanelContainer.new()
		pin_card.custom_minimum_size = Vector2(360, 0)
		var bg_col: Color = Color("#EFFAEF") if completed else (UIThemeHelper.COL_CREAM if unlocked else Color("#DDD3C7"))
		pin_card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(bg_col, UIThemeHelper.COL_BROWN, 24, 4, 8))

		# Anchor cleanly to normalized map coordinates
		pin_card.anchor_left = bp.map_pin_normalized.x
		pin_card.anchor_right = bp.map_pin_normalized.x
		pin_card.anchor_top = bp.map_pin_normalized.y
		pin_card.anchor_bottom = bp.map_pin_normalized.y
		pin_card.offset_left = -180
		pin_card.offset_right = 180
		pin_card.offset_top = -78
		pin_card.offset_bottom = 78

		var pad := MarginContainer.new()
		pad.add_theme_constant_override("margin_top", 14)
		pad.add_theme_constant_override("margin_bottom", 14)
		pad.add_theme_constant_override("margin_left", 18)
		pad.add_theme_constant_override("margin_right", 18)
		pin_card.add_child(pad)

		var vb := VBoxContainer.new()
		vb.add_theme_constant_override("separation", 6)
		pad.add_child(vb)

		var ch_lbl := Label.new()
		ch_lbl.text = "CHAPTER %d" % (i + 1)
		ch_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		ch_lbl.add_theme_font_size_override("font_size", 19)
		ch_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
		vb.add_child(ch_lbl)

		var name_lbl := Label.new()
		name_lbl.text = bp.title
		name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		name_lbl.add_theme_font_size_override("font_size", 26)
		name_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
		vb.add_child(name_lbl)

		var meta_lbl := Label.new()
		meta_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		meta_lbl.add_theme_font_size_override("font_size", 21)
		if completed:
			var best_par: int = int(rec.get("best_par_score", 0))
			var best_t: float = float(rec.get("best_time_sec", 0.0))
			var stamps: String = ""
			if bool(rec.get("earned_par_stamp", false)):
				stamps += "★ Par "
			if bool(rec.get("earned_pace_stamp", false)):
				stamps += "⚡ Pace"
			meta_lbl.text = "Best: %s  •  %s  %s" % [GameManager.format_golf_score(best_par), GameManager.format_time(best_t), stamps.strip_edges()]
			meta_lbl.add_theme_color_override("font_color", UIThemeHelper.golf_score_color(best_par))
		elif unlocked:
			meta_lbl.text = "%d Items • %d Categories" % [bp.target_item_count, bp.category_ids.size()]
			meta_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
		else:
			meta_lbl.text = "🔒 Restore Chapter %d First" % i
			meta_lbl.add_theme_color_override("font_color", Color("#7D6E62"))
		vb.add_child(meta_lbl)

		var play_btn := Button.new()
		play_btn.custom_minimum_size = Vector2(0, 56)
		play_btn.disabled = not unlocked
		play_btn.text = "Replay Block" if completed else ("Tidy This Block!" if unlocked else "Locked")
		var btn_col: Color = UIThemeHelper.COL_MINT if completed else UIThemeHelper.COL_CORAL
		UIThemeHelper.style_button(play_btn, btn_col, Color.WHITE, 16, 24)
		var scene_idx := i
		play_btn.pressed.connect(func():
			SoundFX.play("ui_tap")
			scene_selected.emit(scene_idx)
		)
		vb.add_child(play_btn)

		_pins_layer.add_child(pin_card)
		_pin_buttons.append(pin_card)


func _on_toggle_unlock_all() -> void:
	SoundFX.play("ui_tap")
	_unlock_all = not _unlock_all
	refresh_map()


func _on_reset_save() -> void:
	SoundFX.play("ui_tap")
	SaveManager.reset_progress()
	refresh_map()
