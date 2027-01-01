class_name GameplayScreen
extends Node

## Complete playable mobile-portrait gameplay screen for Willowbrook Tidy.
## Integrates isometric ClutterBoard, CameraController, Category Missions with Peek Guide,
## infinitely expandable Concurrent Golf-Par Bank with staggered Auto-Flush,
## live Occlusion % Tinker Drawer, Story Dialogues, and Before/After Victory Scorecard.

signal return_to_map_requested
signal next_scene_requested(next_index: int)

var blueprint: SceneBlueprint
var generated_level: ClutterGenerator.GeneratedLevel
var current_seed: int = 1001
var occlusion_threshold: float = 0.30
var show_debug: bool = false
var elapsed_time: float = 0.0
var is_playing: bool = false
var _midpoint_shown: bool = false
var _auto_flushing: bool = false
var _level_cleared: bool = false

var _world_bg: ColorRect
var _camera: CameraController
var _board: ClutterBoard
var _mission_mgr: MissionManager
var _bank_mgr: BankManager

# UI Layer nodes
var _hud_layer: CanvasLayer
var _fx_layer: Control
var _top_hud: Control
var _bottom_hud: Control
var _title_label: Label
var _progress_label: Label
var _timer_label: Label
var _mission_box_container: HBoxContainer
var _mission_card_controls: Array[Control] = []
var _bank_slots_container: HBoxContainer
var _bank_scroll: ScrollContainer
var _bank_slot_controls: Array[Control] = []
var _par_badge_panel: PanelContainer
var _par_badge_label: Label
var _bank_count_label: Label
var _toast_panel: PanelContainer
var _toast_label: Label

# Overlays
var _peek_popover: Control
var _tinker_drawer: Control
var _tinker_occ_label: Label
var _tinker_occ_slider: HSlider
var _tinker_debug_check: CheckButton
var _tinker_timer_check: CheckButton
var _tinker_sfx_check: CheckButton
var _tinker_validator_label: Label
var _dialogue_overlay: Control
var _dialogue_speaker_lbl: Label
var _dialogue_text_lbl: Label
var _dialogue_lines: Array = []
var _dialogue_idx: int = 0
var _dialogue_done_cb: Callable
var _victory_overlay: Control
var _victory_title: Label
var _victory_golf_score: Label
var _victory_golf_tier: Label
var _victory_stats: Label
var _victory_next_btn: Button
var _peek_before_btn: Button


func _ready() -> void:
	GameManager.ensure_initialized()
	occlusion_threshold = float(SaveManager.get_setting("occlusion_threshold", 0.30))
	show_debug = bool(SaveManager.get_setting("debug_overlay", false))

	_mission_mgr = MissionManager.new()
	add_child(_mission_mgr)
	_mission_mgr.missions_changed.connect(_rebuild_mission_cards)
	_mission_mgr.mission_completed.connect(_on_mission_completed)
	_mission_mgr.all_missions_completed.connect(_on_all_missions_completed)

	_bank_mgr = BankManager.new()
	add_child(_bank_mgr)
	_bank_mgr.bank_changed.connect(_rebuild_bank_ui)
	_bank_mgr.overflow_expanded.connect(_on_bank_overflow)

	_build_world()
	_build_ui()
	start_scene(GameManager.current_scene_index, GameManager.seed_override)


func _process(delta: float) -> void:
	if is_playing and not _level_cleared:
		elapsed_time += delta
		_update_timer_display()


func _build_world() -> void:
	var bg_layer := CanvasLayer.new()
	bg_layer.layer = -10
	add_child(bg_layer)

	_world_bg = ColorRect.new()
	_world_bg.color = Color("#FCF0DC")
	_world_bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_world_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bg_layer.add_child(_world_bg)

	_board = ClutterBoard.new()
	add_child(_board)
	_board.item_picked.connect(_on_board_item_picked)

	_camera = CameraController.new()
	_camera.enabled = true
	add_child(_camera)
	_camera.board_tapped.connect(_on_board_tapped)


func _build_ui() -> void:
	_hud_layer = CanvasLayer.new()
	_hud_layer.layer = 10
	add_child(_hud_layer)

	# Flying items overlay (non-blocking)
	_fx_layer = Control.new()
	_fx_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fx_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud_layer.add_child(_fx_layer)

	# =========================
	# TOP HUD (Bar + Mission Boxes)
	# =========================
	_top_hud = MarginContainer.new()
	_top_hud.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	_top_hud.add_theme_constant_override("margin_top", 46)
	_top_hud.add_theme_constant_override("margin_left", 24)
	_top_hud.add_theme_constant_override("margin_right", 24)
	_top_hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud_layer.add_child(_top_hud)

	var top_vbox := VBoxContainer.new()
	top_vbox.add_theme_constant_override("separation", 14)
	top_vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_top_hud.add_child(top_vbox)

	# Compact Top Navigation Strip
	var nav_panel := PanelContainer.new()
	nav_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 20, 4, 4))
	top_vbox.add_child(nav_panel)

	var nav_pad := MarginContainer.new()
	nav_pad.add_theme_constant_override("margin_top", 10)
	nav_pad.add_theme_constant_override("margin_bottom", 10)
	nav_pad.add_theme_constant_override("margin_left", 14)
	nav_pad.add_theme_constant_override("margin_right", 14)
	nav_panel.add_child(nav_pad)

	var nav_row := HBoxContainer.new()
	nav_row.add_theme_constant_override("separation", 12)
	nav_pad.add_child(nav_row)

	var map_btn := Button.new()
	map_btn.text = "← Map"
	map_btn.custom_minimum_size = Vector2(138, 60)
	UIThemeHelper.style_button(map_btn, UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 14, 24)
	map_btn.pressed.connect(func():
		SoundFX.play("ui_tap")
		return_to_map_requested.emit()
	)
	nav_row.add_child(map_btn)

	var title_box := VBoxContainer.new()
	title_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_box.alignment = BoxContainer.ALIGNMENT_CENTER
	nav_row.add_child(title_box)

	_title_label = Label.new()
	_title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_title_label.add_theme_font_size_override("font_size", 26)
	_title_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	title_box.add_child(_title_label)

	var sub_row := HBoxContainer.new()
	sub_row.alignment = BoxContainer.ALIGNMENT_CENTER
	sub_row.add_theme_constant_override("separation", 18)
	title_box.add_child(sub_row)

	_progress_label = Label.new()
	_progress_label.add_theme_font_size_override("font_size", 21)
	_progress_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	sub_row.add_child(_progress_label)

	_timer_label = Label.new()
	_timer_label.add_theme_font_size_override("font_size", 21)
	_timer_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	sub_row.add_child(_timer_label)

	var tinker_btn := Button.new()
	tinker_btn.text = "⚙ Tune"
	tinker_btn.custom_minimum_size = Vector2(142, 60)
	UIThemeHelper.style_button(tinker_btn, Color("#EAD2B5"), UIThemeHelper.COL_BROWN, 14, 24)
	tinker_btn.pressed.connect(_toggle_tinker_drawer)
	nav_row.add_child(tinker_btn)

	# Active Mission Boxes Row
	_mission_box_container = HBoxContainer.new()
	_mission_box_container.alignment = BoxContainer.ALIGNMENT_CENTER
	_mission_box_container.add_theme_constant_override("separation", 14)
	_mission_box_container.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_vbox.add_child(_mission_box_container)

	# Midpoint Reaction Toast (hidden until 50%)
	_toast_panel = PanelContainer.new()
	_toast_panel.visible = false
	_toast_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(Color("#FFF2CC"), UIThemeHelper.COL_BROWN, 18, 3, 5))
	top_vbox.add_child(_toast_panel)

	var toast_pad := MarginContainer.new()
	toast_pad.add_theme_constant_override("margin_top", 10)
	toast_pad.add_theme_constant_override("margin_bottom", 10)
	toast_pad.add_theme_constant_override("margin_left", 18)
	toast_pad.add_theme_constant_override("margin_right", 18)
	_toast_panel.add_child(toast_pad)

	_toast_label = Label.new()
	_toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_toast_label.add_theme_font_size_override("font_size", 22)
	_toast_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	toast_pad.add_child(_toast_label)

	# =========================
	# BOTTOM HUD (Infinitely Expandable Golf-Par Bank Tray)
	# =========================
	_bottom_hud = MarginContainer.new()
	_bottom_hud.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	_bottom_hud.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_bottom_hud.add_theme_constant_override("margin_bottom", 34)
	_bottom_hud.add_theme_constant_override("margin_left", 22)
	_bottom_hud.add_theme_constant_override("margin_right", 22)
	_hud_layer.add_child(_bottom_hud)

	var bank_card := PanelContainer.new()
	bank_card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 26, 5, 8))
	_bottom_hud.add_child(bank_card)

	var bank_pad := MarginContainer.new()
	bank_pad.add_theme_constant_override("margin_top", 14)
	bank_pad.add_theme_constant_override("margin_bottom", 16)
	bank_pad.add_theme_constant_override("margin_left", 18)
	bank_pad.add_theme_constant_override("margin_right", 18)
	bank_card.add_child(bank_pad)

	var bank_vbox := VBoxContainer.new()
	bank_vbox.add_theme_constant_override("separation", 10)
	bank_pad.add_child(bank_vbox)

	# Bank Header Row (Title + Live Golf-Par Pill)
	var bank_hdr := HBoxContainer.new()
	bank_vbox.add_child(bank_hdr)

	_bank_count_label = Label.new()
	_bank_count_label.text = "HOLDING BANK  •  0 / 5 PAR SLOTS"
	_bank_count_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_bank_count_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_bank_count_label.add_theme_font_size_override("font_size", 22)
	_bank_count_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	bank_hdr.add_child(_bank_count_label)

	_par_badge_panel = PanelContainer.new()
	_par_badge_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_MINT, UIThemeHelper.COL_BROWN, 14, 3, 2))
	bank_hdr.add_child(_par_badge_panel)

	var par_pad := MarginContainer.new()
	par_pad.add_theme_constant_override("margin_top", 4)
	par_pad.add_theme_constant_override("margin_bottom", 4)
	par_pad.add_theme_constant_override("margin_left", 16)
	par_pad.add_theme_constant_override("margin_right", 16)
	_par_badge_panel.add_child(par_pad)

	_par_badge_label = Label.new()
	_par_badge_label.text = "GOLF: -5"
	_par_badge_label.add_theme_font_size_override("font_size", 23)
	_par_badge_label.add_theme_color_override("font_color", Color.WHITE)
	par_pad.add_child(_par_badge_label)

	# Horizontally Scrollable Infinitely Expandable Slot Row
	_bank_scroll = ScrollContainer.new()
	_bank_scroll.custom_minimum_size = Vector2(0, 178)
	_bank_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_bank_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	bank_vbox.add_child(_bank_scroll)

	_bank_slots_container = HBoxContainer.new()
	_bank_slots_container.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_bank_slots_container.alignment = BoxContainer.ALIGNMENT_CENTER
	_bank_slots_container.add_theme_constant_override("separation", 12)
	_bank_scroll.add_child(_bank_slots_container)

	# Build modal overlays
	_build_peek_popover()
	_build_tinker_drawer()
	_build_dialogue_overlay()
	_build_victory_overlay()


func _build_peek_popover() -> void:
	_peek_popover = Control.new()
	_peek_popover.visible = false
	_peek_popover.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_hud_layer.add_child(_peek_popover)

	var dismiss_bg := Button.new()
	dismiss_bg.flat = true
	dismiss_bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dismiss_bg.pressed.connect(func(): _peek_popover.visible = false)
	_peek_popover.add_child(dismiss_bg)

	var scrim := ColorRect.new()
	scrim.color = Color(0.16, 0.10, 0.06, 0.45)
	scrim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	scrim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_peek_popover.add_child(scrim)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_peek_popover.add_child(center)

	var card := PanelContainer.new()
	card.name = "PeekCard"
	card.custom_minimum_size = Vector2(860, 0)
	card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 28, 5, 10))
	center.add_child(card)


func _show_category_peek(cat_id: StringName) -> void:
	var cat := GameManager.get_category(cat_id)
	if cat == null:
		return
	SoundFX.play("ui_tap")
	var card: PanelContainer = _peek_popover.find_child("PeekCard", true, false)
	for c in card.get_children():
		c.queue_free()

	var pad := MarginContainer.new()
	pad.add_theme_constant_override("margin_top", 26)
	pad.add_theme_constant_override("margin_bottom", 26)
	pad.add_theme_constant_override("margin_left", 28)
	pad.add_theme_constant_override("margin_right", 28)
	card.add_child(pad)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 16)
	pad.add_child(vb)

	var hdr := Label.new()
	hdr.text = cat.display_name + " — Category Guide"
	hdr.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hdr.add_theme_font_size_override("font_size", 34)
	hdr.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vb.add_child(hdr)

	var desc := Label.new()
	desc.text = cat.hint_description
	desc.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	desc.add_theme_font_size_override("font_size", 24)
	desc.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	vb.add_child(desc)

	var grid := GridContainer.new()
	grid.columns = 4
	grid.add_theme_constant_override("h_separation", 14)
	grid.add_theme_constant_override("v_separation", 14)
	grid.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	vb.add_child(grid)

	var preview_count: int = mini(8, cat.items.size())
	for i in range(preview_count):
		var idef: ItemDefinition = cat.items[i]
		var tile := PanelContainer.new()
		tile.custom_minimum_size = Vector2(180, 180)
		tile.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN_SOFT, 16, 2, 0))
		var t_vb := VBoxContainer.new()
		t_vb.alignment = BoxContainer.ALIGNMENT_CENTER
		var tr := TextureRect.new()
		tr.texture = idef.texture
		tr.custom_minimum_size = Vector2(120, 120)
		tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		t_vb.add_child(tr)
		var nl := Label.new()
		nl.text = idef.display_name
		nl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		nl.add_theme_font_size_override("font_size", 17)
		nl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
		t_vb.add_child(nl)
		tile.add_child(t_vb)
		grid.add_child(tile)

	var close_btn := Button.new()
	close_btn.text = "Got It!"
	close_btn.custom_minimum_size = Vector2(280, 68)
	close_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	UIThemeHelper.style_button(close_btn, cat.accent_color, Color.WHITE, 18, 26)
	close_btn.pressed.connect(func(): _peek_popover.visible = false)
	vb.add_child(close_btn)

	_peek_popover.visible = true


func _build_tinker_drawer() -> void:
	_tinker_drawer = Control.new()
	_tinker_drawer.visible = false
	_tinker_drawer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_hud_layer.add_child(_tinker_drawer)

	var scrim := ColorRect.new()
	scrim.color = UIThemeHelper.COL_DARK_SCRIM
	scrim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_tinker_drawer.add_child(scrim)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_tinker_drawer.add_child(center)

	var card := PanelContainer.new()
	card.custom_minimum_size = Vector2(880, 0)
	card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 28, 5, 10))
	center.add_child(card)

	var pad := MarginContainer.new()
	pad.add_theme_constant_override("margin_top", 28)
	pad.add_theme_constant_override("margin_bottom", 28)
	pad.add_theme_constant_override("margin_left", 32)
	pad.add_theme_constant_override("margin_right", 32)
	card.add_child(pad)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 18)
	pad.add_child(vb)

	var hdr := Label.new()
	hdr.text = "⚙ Gameplay & Occlusion Tuner"
	hdr.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hdr.add_theme_font_size_override("font_size", 36)
	hdr.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vb.add_child(hdr)

	# Occlusion % Slider (live configurable, starting at 30%)
	_tinker_occ_label = Label.new()
	_tinker_occ_label.add_theme_font_size_override("font_size", 25)
	_tinker_occ_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vb.add_child(_tinker_occ_label)

	_tinker_occ_slider = HSlider.new()
	_tinker_occ_slider.min_value = 0.0
	_tinker_occ_slider.max_value = 1.0
	_tinker_occ_slider.step = 0.05
	_tinker_occ_slider.value = occlusion_threshold
	_tinker_occ_slider.custom_minimum_size = Vector2(0, 46)
	_tinker_occ_slider.value_changed.connect(_on_occlusion_slider_changed)
	vb.add_child(_tinker_occ_slider)

	var occ_note := Label.new()
	occ_note.text = "Computed strictly on non-transparent object pixels (ignoring sprite squares). Lower = stricter stacking; 100% = tap any visible pixel."
	occ_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	occ_note.add_theme_font_size_override("font_size", 20)
	occ_note.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	vb.add_child(occ_note)

	_tinker_debug_check = CheckButton.new()
	_tinker_debug_check.text = "Show Live Opaque Occlusion % & Zones"
	_tinker_debug_check.button_pressed = show_debug
	_tinker_debug_check.add_theme_font_size_override("font_size", 24)
	_tinker_debug_check.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	_tinker_debug_check.toggled.connect(func(on: bool):
		show_debug = on
		SaveManager.set_setting("debug_overlay", on)
		_board.set_debug_overlay(on)
	)
	vb.add_child(_tinker_debug_check)

	_tinker_timer_check = CheckButton.new()
	_tinker_timer_check.text = "Show Pace Timer on HUD"
	_tinker_timer_check.button_pressed = bool(SaveManager.get_setting("show_timer", true))
	_tinker_timer_check.add_theme_font_size_override("font_size", 24)
	_tinker_timer_check.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	_tinker_timer_check.toggled.connect(func(on: bool):
		SaveManager.set_setting("show_timer", on)
		_update_timer_display()
	)
	vb.add_child(_tinker_timer_check)

	_tinker_sfx_check = CheckButton.new()
	_tinker_sfx_check.text = "Cozy SFX Enabled"
	_tinker_sfx_check.button_pressed = bool(SaveManager.get_setting("sfx_enabled", true))
	_tinker_sfx_check.add_theme_font_size_override("font_size", 24)
	_tinker_sfx_check.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	_tinker_sfx_check.toggled.connect(func(on: bool):
		SaveManager.set_setting("sfx_enabled", on)
	)
	vb.add_child(_tinker_sfx_check)

	# Validator status readout
	var val_panel := PanelContainer.new()
	val_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN_SOFT, 16, 2, 0))
	vb.add_child(val_panel)
	var vp_pad := MarginContainer.new()
	vp_pad.add_theme_constant_override("margin_top", 12)
	vp_pad.add_theme_constant_override("margin_bottom", 12)
	vp_pad.add_theme_constant_override("margin_left", 16)
	vp_pad.add_theme_constant_override("margin_right", 16)
	val_panel.add_child(vp_pad)
	_tinker_validator_label = Label.new()
	_tinker_validator_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_tinker_validator_label.add_theme_font_size_override("font_size", 20)
	_tinker_validator_label.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vp_pad.add_child(_tinker_validator_label)

	var btn_row := HBoxContainer.new()
	btn_row.alignment = BoxContainer.ALIGNMENT_CENTER
	btn_row.add_theme_constant_override("separation", 18)
	vb.add_child(btn_row)

	var reshuffle_btn := Button.new()
	reshuffle_btn.text = "🔀 New Validated Seed"
	reshuffle_btn.custom_minimum_size = Vector2(360, 74)
	UIThemeHelper.style_button(reshuffle_btn, UIThemeHelper.COL_MINT, Color.WHITE, 18, 25)
	reshuffle_btn.pressed.connect(func():
		SoundFX.play("ui_tap")
		_tinker_drawer.visible = false
		_camera.input_enabled = true
		start_scene(blueprint.scene_index, randi_range(100, 999999), true)
	)
	btn_row.add_child(reshuffle_btn)

	var close_btn := Button.new()
	close_btn.text = "Resume"
	close_btn.custom_minimum_size = Vector2(240, 74)
	UIThemeHelper.style_button(close_btn, UIThemeHelper.COL_CORAL, Color.WHITE, 18, 25)
	close_btn.pressed.connect(_toggle_tinker_drawer)
	btn_row.add_child(close_btn)

	_update_occlusion_label()


func _build_dialogue_overlay() -> void:
	_dialogue_overlay = Control.new()
	_dialogue_overlay.visible = false
	_dialogue_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_hud_layer.add_child(_dialogue_overlay)

	var scrim := ColorRect.new()
	scrim.color = Color(0.16, 0.10, 0.06, 0.42)
	scrim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_dialogue_overlay.add_child(scrim)

	var bot := MarginContainer.new()
	bot.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	bot.grow_vertical = Control.GROW_DIRECTION_BEGIN
	bot.add_theme_constant_override("margin_bottom", 70)
	bot.add_theme_constant_override("margin_left", 36)
	bot.add_theme_constant_override("margin_right", 36)
	_dialogue_overlay.add_child(bot)

	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 28, 5, 10))
	bot.add_child(card)

	var pad := MarginContainer.new()
	pad.add_theme_constant_override("margin_top", 26)
	pad.add_theme_constant_override("margin_bottom", 26)
	pad.add_theme_constant_override("margin_left", 30)
	pad.add_theme_constant_override("margin_right", 30)
	card.add_child(pad)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 16)
	pad.add_child(vb)

	_dialogue_speaker_lbl = Label.new()
	_dialogue_speaker_lbl.add_theme_font_size_override("font_size", 28)
	_dialogue_speaker_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_CORAL)
	vb.add_child(_dialogue_speaker_lbl)

	_dialogue_text_lbl = Label.new()
	_dialogue_text_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_dialogue_text_lbl.custom_minimum_size = Vector2(0, 120)
	_dialogue_text_lbl.add_theme_font_size_override("font_size", 27)
	_dialogue_text_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vb.add_child(_dialogue_text_lbl)

	var btns := HBoxContainer.new()
	btns.alignment = BoxContainer.ALIGNMENT_END
	btns.add_theme_constant_override("separation", 16)
	vb.add_child(btns)

	var skip_btn := Button.new()
	skip_btn.text = "Skip"
	skip_btn.custom_minimum_size = Vector2(160, 66)
	UIThemeHelper.style_button(skip_btn, UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 16, 24)
	skip_btn.pressed.connect(_finish_dialogue)
	btns.add_child(skip_btn)

	var next_btn := Button.new()
	next_btn.text = "Continue →"
	next_btn.custom_minimum_size = Vector2(260, 66)
	UIThemeHelper.style_button(next_btn, UIThemeHelper.COL_CORAL, Color.WHITE, 16, 24)
	next_btn.pressed.connect(_advance_dialogue)
	btns.add_child(next_btn)


func _build_victory_overlay() -> void:
	_victory_overlay = Control.new()
	_victory_overlay.visible = false
	_victory_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_victory_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud_layer.add_child(_victory_overlay)

	# Top "Hold to Peek Before" pill so the sparkling diorama stays clearly visible in the middle!
	var top_m := MarginContainer.new()
	top_m.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	top_m.add_theme_constant_override("margin_top", 60)
	top_m.add_theme_constant_override("margin_left", 40)
	top_m.add_theme_constant_override("margin_right", 40)
	top_m.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_victory_overlay.add_child(top_m)

	var top_vb := VBoxContainer.new()
	top_vb.alignment = BoxContainer.ALIGNMENT_CENTER
	top_vb.add_theme_constant_override("separation", 14)
	top_m.add_child(top_vb)

	var banner := PanelContainer.new()
	banner.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(Color("#EFFAEF"), UIThemeHelper.COL_BROWN, 24, 5, 8))
	top_vb.add_child(banner)
	var bp := MarginContainer.new()
	bp.add_theme_constant_override("margin_top", 16)
	bp.add_theme_constant_override("margin_bottom", 16)
	banner.add_child(bp)
	_victory_title = Label.new()
	_victory_title.text = "✨ ALL CLEAN! ✨"
	_victory_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_victory_title.add_theme_font_size_override("font_size", 42)
	_victory_title.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	bp.add_child(_victory_title)

	_peek_before_btn = Button.new()
	_peek_before_btn.text = "👀 Hold to Peek Before Mess"
	_peek_before_btn.custom_minimum_size = Vector2(460, 68)
	_peek_before_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	UIThemeHelper.style_button(_peek_before_btn, UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 20, 24)
	_peek_before_btn.button_down.connect(func(): _board.set_peek_before(true))
	_peek_before_btn.button_up.connect(func(): _board.set_peek_before(false))
	top_vb.add_child(_peek_before_btn)

	# Bottom Scorecard Card
	var bot_m := MarginContainer.new()
	bot_m.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	bot_m.grow_vertical = Control.GROW_DIRECTION_BEGIN
	bot_m.add_theme_constant_override("margin_bottom", 46)
	bot_m.add_theme_constant_override("margin_left", 32)
	bot_m.add_theme_constant_override("margin_right", 32)
	_victory_overlay.add_child(bot_m)

	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 28, 5, 10))
	bot_m.add_child(card)

	var pad := MarginContainer.new()
	pad.add_theme_constant_override("margin_top", 24)
	pad.add_theme_constant_override("margin_bottom", 24)
	pad.add_theme_constant_override("margin_left", 26)
	pad.add_theme_constant_override("margin_right", 26)
	card.add_child(pad)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 12)
	pad.add_child(vb)

	_victory_golf_score = Label.new()
	_victory_golf_score.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_victory_golf_score.add_theme_font_size_override("font_size", 56)
	vb.add_child(_victory_golf_score)

	_victory_golf_tier = Label.new()
	_victory_golf_tier.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_victory_golf_tier.add_theme_font_size_override("font_size", 28)
	_victory_golf_tier.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
	vb.add_child(_victory_golf_tier)

	_victory_stats = Label.new()
	_victory_stats.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_victory_stats.add_theme_font_size_override("font_size", 23)
	_victory_stats.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN_SOFT)
	vb.add_child(_victory_stats)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 14)
	vb.add_child(actions)

	var map_b := Button.new()
	map_b.text = "Town Map"
	map_b.custom_minimum_size = Vector2(230, 74)
	UIThemeHelper.style_button(map_b, UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 18, 24)
	map_b.pressed.connect(func():
		SoundFX.play("ui_tap")
		return_to_map_requested.emit()
	)
	actions.add_child(map_b)

	var remix_b := Button.new()
	remix_b.text = "🔀 Remix"
	remix_b.custom_minimum_size = Vector2(220, 74)
	UIThemeHelper.style_button(remix_b, UIThemeHelper.COL_GOLD, Color.WHITE, 18, 24)
	remix_b.pressed.connect(func():
		SoundFX.play("ui_tap")
		start_scene(blueprint.scene_index, randi_range(100, 999999), true)
	)
	actions.add_child(remix_b)

	_victory_next_btn = Button.new()
	_victory_next_btn.text = "Next Chapter →"
	_victory_next_btn.custom_minimum_size = Vector2(310, 74)
	UIThemeHelper.style_button(_victory_next_btn, UIThemeHelper.COL_MINT, Color.WHITE, 18, 25)
	_victory_next_btn.pressed.connect(func():
		SoundFX.play("ui_tap")
		var nxt := blueprint.scene_index + 1
		if nxt < GameManager.scenes.size():
			next_scene_requested.emit(nxt)
		else:
			return_to_map_requested.emit()
	)
	actions.add_child(_victory_next_btn)


# ============================================================
# SCENE START & PROCEDURAL GENERATION
# ============================================================

func start_scene(scene_idx: int, seed_val: int = -1, skip_intro: bool = false) -> void:
	GameManager.current_scene_index = clampi(scene_idx, 0, GameManager.scenes.size() - 1)
	blueprint = GameManager.get_current_blueprint()
	current_seed = blueprint.default_seed if seed_val < 0 else seed_val

	_level_cleared = false
	_midpoint_shown = false
	_auto_flushing = false
	elapsed_time = 0.0
	is_playing = false
	_victory_overlay.visible = false
	_dialogue_overlay.visible = false
	_peek_popover.visible = false
	_tinker_drawer.visible = false
	_toast_panel.visible = false
	_top_hud.visible = true
	_bottom_hud.visible = true

	# Seamlessly match world backdrop sky to diorama edge color (zero seam!)
	var dio_tex := GameManager.load_texture_safe(blueprint.diorama_texture_path)
	if dio_tex != null:
		var dio_img := dio_tex.get_image()
		if dio_img != null and not dio_img.is_empty():
			_world_bg.color = dio_img.get_pixel(2, 2)

	var t0 := Time.get_ticks_msec()
	generated_level = ClutterGenerator.generate_validated_level(
		blueprint, GameManager.categories, current_seed, occlusion_threshold, 35
	)
	var gen_ms := Time.get_ticks_msec() - t0

	_board.build_board(blueprint, generated_level, occlusion_threshold, show_debug)
	_camera.configure_for_diorama(blueprint.diorama_world_size)
	_camera.input_enabled = true

	_bank_mgr.reset()
	_mission_mgr.setup(generated_level.mission_queue, blueprint.initial_active_missions, blueprint.max_active_missions)

	_title_label.text = blueprint.title
	_update_progress_display()
	_update_timer_display()

	var rep := generated_level.report
	_tinker_validator_label.text = "Validated Seed #%d (%d ms, %d try)\nSolver Peak Bank: %d / 5 (%s) • Initially Buried: %d%%" % [
		generated_level.seed_used,
		gen_ms,
		generated_level.attempts,
		rep.solver_peak_bank,
		GameManager.format_golf_score(rep.solver_peak_bank - 5),
		int(round(rep.initial_buried_ratio * 100.0)),
	]

	if not skip_intro and not blueprint.intro_dialogue.is_empty():
		_start_dialogue(blueprint.intro_dialogue, func():
			is_playing = true
			_camera.input_enabled = true
		)
	else:
		is_playing = true
		_camera.input_enabled = true


# ============================================================
# INTERACTION, BANK AUTO-FLUSH & FLIGHT ANIMATIONS
# ============================================================

func _on_board_tapped(world_pos: Vector2) -> void:
	if not is_playing or _level_cleared or _auto_flushing:
		return
	if _peek_popover.visible or _tinker_drawer.visible or _dialogue_overlay.visible:
		return
	_board.try_pick_at_world_pos(world_pos)


func _on_board_item_picked(sim: OcclusionEngine.SimItem, screen_pos: Vector2) -> void:
	var mission_idx: int = _mission_mgr.find_active_mission_index(sim.category_id)
	if mission_idx != -1:
		SoundFX.play("pick_mission", randf_range(0.95, 1.08))
		SoundFX.vibrate(12)
		var target_pos: Vector2 = _get_mission_card_center(mission_idx)
		_spawn_flying_sprite(sim.item_def.texture, screen_pos, target_pos, 0.26)
		_mission_mgr.record_delivery(mission_idx)
		_update_progress_display()
		_check_midpoint_toast()
	else:
		SoundFX.play("pick_bank", randf_range(0.94, 1.06))
		SoundFX.vibrate(12)
		var slot_idx: int = _bank_mgr.add_item(sim.item_def)
		# Wait a frame so newly expanded bank slots have layout positions
		await get_tree().process_frame
		var slot_pos: Vector2 = _get_bank_slot_center(slot_idx)
		_spawn_flying_sprite(sim.item_def.texture, screen_pos, slot_pos, 0.28)
		_scroll_bank_to_end_if_overflow()


func _on_mission_completed(_slot_index: int, _category_id: StringName) -> void:
	SoundFX.play("box_complete")
	SoundFX.vibrate(25)
	_trigger_bank_auto_flush()


func _trigger_bank_auto_flush() -> void:
	if _auto_flushing or _level_cleared:
		return
	_auto_flushing = true
	var chain_step: int = 0

	while not _level_cleared:
		var found_match: bool = false
		for mi in range(_mission_mgr.active_missions.size()):
			var cat_id: StringName = _mission_mgr.active_missions[mi]["category_id"]
			var popped: Dictionary = _bank_mgr.pop_matching_one(cat_id)
			if not popped.is_empty():
				found_match = true
				var from_pos: Vector2 = _get_bank_slot_center(int(popped["index"]))
				var to_pos: Vector2 = _get_mission_card_center(mi)
				var idef: ItemDefinition = popped["item_def"]
				SoundFX.play_flush_note(chain_step)
				chain_step += 1
				_spawn_flying_sprite(idef.texture, from_pos, to_pos, 0.24)
				_mission_mgr.record_delivery(mi)
				_update_progress_display()
				_check_midpoint_toast()
				await get_tree().create_timer(0.085).timeout
				break
		if not found_match:
			break

	_auto_flushing = false


func _on_bank_overflow(_new_peak: int, _new_par: int) -> void:
	SoundFX.play("overflow")
	# Subtle pop animation on the Par badge
	if is_instance_valid(_par_badge_panel):
		var tw := create_tween()
		tw.tween_property(_par_badge_panel, "scale", Vector2(1.16, 1.16), 0.10)
		tw.tween_property(_par_badge_panel, "scale", Vector2.ONE, 0.16)


func _on_all_missions_completed() -> void:
	if _level_cleared:
		return
	_level_cleared = true
	is_playing = false
	_camera.input_enabled = false

	var par_score: int = _bank_mgr.get_par_score()
	SaveManager.record_scene_clear(
		String(blueprint.scene_id),
		par_score,
		_bank_mgr.peak_concurrent,
		elapsed_time,
		blueprint.par_time_seconds
	)

	await get_tree().create_timer(0.35).timeout
	SoundFX.play("scene_clear")
	_top_hud.visible = false
	_bottom_hud.visible = false
	_camera.frame_full_diorama_animated(blueprint.diorama_world_size)
	_board.spawn_clean_sparkles()

	await get_tree().create_timer(0.65).timeout
	if not blueprint.outro_dialogue.is_empty():
		_start_dialogue(blueprint.outro_dialogue, _show_victory_scorecard)
	else:
		_show_victory_scorecard()


func _show_victory_scorecard() -> void:
	var par_score: int = _bank_mgr.get_par_score()
	var score_str := GameManager.format_golf_score(par_score)
	var tier_str := GameManager.get_golf_tier_name(par_score)

	_victory_title.text = "✨ %s Restored! ✨" % blueprint.title
	_victory_golf_score.text = "GOLF SCORE: %s" % score_str
	_victory_golf_score.add_theme_color_override("font_color", UIThemeHelper.golf_score_color(par_score))
	_victory_golf_tier.text = tier_str

	var par_stamp := "★ Par Stamp" if par_score <= 0 else "Try ≤ 5 Peak for Par Stamp"
	var pace_stamp := "⚡ Pace Stamp" if elapsed_time <= blueprint.par_time_seconds else "Par Time %s" % GameManager.format_time(blueprint.par_time_seconds)
	_victory_stats.text = "Peak Concurrent Bank: %d / 5  •  Time: %s\n%s  •  %s" % [
		_bank_mgr.peak_concurrent,
		GameManager.format_time(elapsed_time),
		par_stamp,
		pace_stamp,
	]

	var has_next: bool = (blueprint.scene_index + 1) < GameManager.scenes.size()
	_victory_next_btn.text = "Next Chapter →" if has_next else "Finish Demo ★"
	_victory_overlay.visible = true


# ============================================================
# HUD RENDERING HELPERS
# ============================================================

func _rebuild_mission_cards() -> void:
	for c in _mission_box_container.get_children():
		c.queue_free()
	_mission_card_controls.clear()

	for i in range(_mission_mgr.active_missions.size()):
		var m: Dictionary = _mission_mgr.active_missions[i]
		var cat := GameManager.get_category(m["category_id"])
		var collected: int = int(m["collected"])
		var target: int = int(m["target"])

		var card_btn := Button.new()
		card_btn.custom_minimum_size = Vector2(318, 178)
		card_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var card_bg := UIThemeHelper.make_panel_style(UIThemeHelper.COL_CREAM, UIThemeHelper.COL_BROWN, 22, 4, 6)
		card_btn.add_theme_stylebox_override("normal", card_bg)
		card_btn.add_theme_stylebox_override("hover", UIThemeHelper.make_panel_style(Color("#FFFDF7"), UIThemeHelper.COL_BROWN, 22, 4, 6))
		card_btn.add_theme_stylebox_override("pressed", UIThemeHelper.make_panel_style(UIThemeHelper.COL_WARM_PANEL, UIThemeHelper.COL_BROWN, 22, 4, 2))
		card_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		var cid: StringName = m["category_id"]
		card_btn.pressed.connect(func(): _show_category_peek(cid))

		var pad := MarginContainer.new()
		pad.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		pad.add_theme_constant_override("margin_top", 10)
		pad.add_theme_constant_override("margin_bottom", 10)
		pad.add_theme_constant_override("margin_left", 12)
		pad.add_theme_constant_override("margin_right", 12)
		pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
		card_btn.add_child(pad)

		var vb := VBoxContainer.new()
		vb.alignment = BoxContainer.ALIGNMENT_CENTER
		vb.add_theme_constant_override("separation", 4)
		vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pad.add_child(vb)

		var top_row := HBoxContainer.new()
		top_row.alignment = BoxContainer.ALIGNMENT_CENTER
		top_row.add_theme_constant_override("separation", 8)
		top_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		vb.add_child(top_row)

		if cat != null and cat.icon != null:
			var icon_rect := TextureRect.new()
			icon_rect.texture = cat.icon
			icon_rect.custom_minimum_size = Vector2(72, 72)
			icon_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			icon_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			icon_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
			top_row.add_child(icon_rect)

		var count_lbl := Label.new()
		count_lbl.text = "%d/%d" % [collected, target]
		count_lbl.add_theme_font_size_override("font_size", 32)
		count_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
		count_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		top_row.add_child(count_lbl)

		var name_lbl := Label.new()
		name_lbl.text = cat.display_name if cat != null else String(cid)
		name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		name_lbl.clip_text = true
		name_lbl.add_theme_font_size_override("font_size", 21)
		name_lbl.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
		name_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		vb.add_child(name_lbl)

		# Progress bar
		var bar := ProgressBar.new()
		bar.max_value = float(maxi(1, target))
		bar.value = float(collected)
		bar.show_percentage = false
		bar.custom_minimum_size = Vector2(0, 14)
		bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bar.add_theme_stylebox_override("background", UIThemeHelper.make_panel_style(Color("#E9DAC6"), UIThemeHelper.COL_BROWN_SOFT, 7, 2, 0))
		var accent: Color = cat.accent_color if cat != null else UIThemeHelper.COL_MINT
		bar.add_theme_stylebox_override("fill", UIThemeHelper.make_panel_style(accent, accent.darkened(0.2), 7, 0, 0))
		vb.add_child(bar)

		_mission_box_container.add_child(card_btn)
		_mission_card_controls.append(card_btn)


func _rebuild_bank_ui() -> void:
	for c in _bank_slots_container.get_children():
		c.queue_free()
	_bank_slot_controls.clear()

	var slot_count: int = _bank_mgr.get_visible_slot_count()
	var par_score: int = _bank_mgr.get_par_score()
	var score_str := GameManager.format_golf_score(par_score)
	var badge_col := UIThemeHelper.golf_score_color(par_score)

	_bank_count_label.text = "BANK: %d / 5 PAR  (Peak: %d)" % [_bank_mgr.items.size(), _bank_mgr.peak_concurrent]
	_par_badge_label.text = "GOLF: %s" % score_str
	_par_badge_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(badge_col, UIThemeHelper.COL_BROWN, 14, 3, 2))

	for i in range(slot_count):
		# Visual Par-5 Divider between Slot 5 and Overflow Slots (+1, +2...)
		if i == BankManager.PAR_SLOTS:
			var sep := Panel.new()
			sep.custom_minimum_size = Vector2(6, 136)
			sep.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(UIThemeHelper.COL_AMBER, UIThemeHelper.COL_AMBER, 3, 0, 0))
			_bank_slots_container.add_child(sep)

		var is_overflow: bool = i >= BankManager.PAR_SLOTS
		var slot_panel := PanelContainer.new()
		slot_panel.custom_minimum_size = Vector2(166, 162)
		var slot_bg := Color("#FFF0D9") if is_overflow else UIThemeHelper.COL_WARM_PANEL
		var slot_border := UIThemeHelper.COL_AMBER if is_overflow else UIThemeHelper.COL_BROWN_SOFT
		slot_panel.add_theme_stylebox_override("panel", UIThemeHelper.make_panel_style(slot_bg, slot_border, 18, 3, 0))

		var slot_vb := VBoxContainer.new()
		slot_vb.alignment = BoxContainer.ALIGNMENT_CENTER
		slot_vb.add_theme_constant_override("separation", 2)
		slot_panel.add_child(slot_vb)

		if i < _bank_mgr.items.size():
			var idef: ItemDefinition = _bank_mgr.items[i]["item_def"]
			var tr := TextureRect.new()
			tr.texture = idef.texture
			tr.custom_minimum_size = Vector2(112, 112)
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			slot_vb.add_child(tr)

			var cat := GameManager.get_category(idef.category_id)
			var tag := Label.new()
			tag.text = cat.display_name if cat != null else idef.display_name
			tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			tag.clip_text = true
			tag.custom_minimum_size = Vector2(148, 0)
			tag.add_theme_font_size_override("font_size", 16)
			tag.add_theme_color_override("font_color", UIThemeHelper.COL_BROWN)
			slot_vb.add_child(tag)
		else:
			var num := Label.new()
			num.text = "+%d" % (i - BankManager.PAR_SLOTS + 1) if is_overflow else str(i + 1)
			num.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			num.add_theme_font_size_override("font_size", 28)
			num.add_theme_color_override("font_color", Color(0.55, 0.42, 0.30, 0.38))
			slot_vb.add_child(num)

		_bank_slots_container.add_child(slot_panel)
		_bank_slot_controls.append(slot_panel)


func _scroll_bank_to_end_if_overflow() -> void:
	if _bank_mgr.items.size() > BankManager.PAR_SLOTS:
		await get_tree().process_frame
		_bank_scroll.scroll_horizontal = int(_bank_slots_container.size.x)


func _get_mission_card_center(slot_idx: int) -> Vector2:
	if slot_idx >= 0 and slot_idx < _mission_card_controls.size():
		var c: Control = _mission_card_controls[slot_idx]
		if is_instance_valid(c):
			return c.global_position + c.size * 0.5
	return Vector2(540, 240)


func _get_bank_slot_center(slot_idx: int) -> Vector2:
	if slot_idx >= 0 and slot_idx < _bank_slot_controls.size():
		var c: Control = _bank_slot_controls[slot_idx]
		if is_instance_valid(c):
			return c.global_position + c.size * 0.5
	return Vector2(540, 1740)


func _spawn_flying_sprite(tex: Texture2D, from_pos: Vector2, to_pos: Vector2, duration: float) -> void:
	if tex == null:
		return
	var tr := TextureRect.new()
	tr.texture = tex
	tr.custom_minimum_size = Vector2(128, 128)
	tr.size = Vector2(128, 128)
	tr.pivot_offset = Vector2(64, 64)
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tr.position = from_pos - Vector2(64, 64)
	_fx_layer.add_child(tr)

	var mid_ctrl: Vector2 = (from_pos + to_pos) * 0.5 + Vector2(0, -140.0)
	var tw := create_tween()
	tw.tween_method(func(t: float):
		if not is_instance_valid(tr):
			return
		var q0 := from_pos.lerp(mid_ctrl, t)
		var q1 := mid_ctrl.lerp(to_pos, t)
		var p := q0.lerp(q1, t)
		tr.position = p - Vector2(64, 64)
		var s := 1.18 - 0.42 * t
		tr.scale = Vector2(s, s)
	, 0.0, 1.0, duration).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN_OUT)
	tw.tween_callback(tr.queue_free)


func _update_progress_display() -> void:
	_progress_label.text = "%d / %d Cleared" % [_mission_mgr.total_items_collected, _mission_mgr.total_items_target]


func _update_timer_display() -> void:
	var show_t: bool = bool(SaveManager.get_setting("show_timer", true))
	_timer_label.visible = show_t
	if show_t and blueprint != null:
		_timer_label.text = "⏱ %s / %s" % [GameManager.format_time(elapsed_time), GameManager.format_time(blueprint.par_time_seconds)]


func _check_midpoint_toast() -> void:
	if _midpoint_shown or blueprint == null or blueprint.midpoint_toast.is_empty():
		return
	if _mission_mgr.total_items_target > 0 and _mission_mgr.total_items_collected * 2 >= _mission_mgr.total_items_target:
		_midpoint_shown = true
		_toast_label.text = blueprint.midpoint_toast
		_toast_panel.visible = true
		_toast_panel.modulate.a = 0.0
		var tw := create_tween()
		tw.tween_property(_toast_panel, "modulate:a", 1.0, 0.25)
		tw.tween_interval(3.4)
		tw.tween_property(_toast_panel, "modulate:a", 0.0, 0.45)
		tw.tween_callback(func(): _toast_panel.visible = false)


# ============================================================
# TINKER DRAWER & DIALOGUE CONTROLS
# ============================================================

func _toggle_tinker_drawer() -> void:
	SoundFX.play("ui_tap")
	_tinker_drawer.visible = not _tinker_drawer.visible
	_camera.input_enabled = not _tinker_drawer.visible


func _on_occlusion_slider_changed(val: float) -> void:
	occlusion_threshold = val
	SaveManager.set_setting("occlusion_threshold", val)
	_update_occlusion_label()
	_board.set_occlusion_threshold(val)


func _update_occlusion_label() -> void:
	_tinker_occ_label.text = "Max Pickable Opaque Occlusion: %d%%" % int(round(occlusion_threshold * 100.0))


func _start_dialogue(lines: Array, on_done: Callable) -> void:
	_dialogue_lines = lines
	_dialogue_idx = 0
	_dialogue_done_cb = on_done
	_dialogue_overlay.visible = true
	_camera.input_enabled = false
	_show_current_dialogue_line()


func _show_current_dialogue_line() -> void:
	if _dialogue_idx >= _dialogue_lines.size():
		_finish_dialogue()
		return
	var line: Dictionary = _dialogue_lines[_dialogue_idx]
	_dialogue_speaker_lbl.text = String(line.get("speaker", ""))
	_dialogue_text_lbl.text = String(line.get("text", ""))


func _advance_dialogue() -> void:
	SoundFX.play("ui_tap")
	_dialogue_idx += 1
	_show_current_dialogue_line()


func _finish_dialogue() -> void:
	_dialogue_overlay.visible = false
	if _dialogue_done_cb.is_valid():
		_dialogue_done_cb.call()
