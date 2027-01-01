extends Node

## Root application router transitioning smoothly between TownMapScreen and GameplayScreen.

const TOWN_MAP_SCENE := preload("res://scenes/town_map.tscn")
const GAMEPLAY_SCENE := preload("res://scenes/gameplay.tscn")

var _active_screen: Node


func _ready() -> void:
	GameManager.ensure_initialized()
	_show_town_map()


func _show_town_map() -> void:
	_swap_screen(TOWN_MAP_SCENE.instantiate())
	var map_screen: TownMapScreen = _active_screen
	map_screen.scene_selected.connect(_on_scene_selected)


func _on_scene_selected(scene_idx: int) -> void:
	GameManager.current_scene_index = scene_idx
	GameManager.seed_override = -1
	_show_gameplay()


func _show_gameplay() -> void:
	_swap_screen(GAMEPLAY_SCENE.instantiate())
	var gp: GameplayScreen = _active_screen
	gp.return_to_map_requested.connect(_show_town_map)
	gp.next_scene_requested.connect(func(next_idx: int):
		GameManager.current_scene_index = next_idx
		GameManager.seed_override = -1
		gp.start_scene(next_idx, -1, false)
	)


func _swap_screen(new_node: Node) -> void:
	if is_instance_valid(_active_screen):
		_active_screen.queue_free()
	_active_screen = new_node
	add_child(_active_screen)
