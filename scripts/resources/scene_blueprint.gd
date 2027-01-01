class_name SceneBlueprint
extends Resource

## Full data definition for one story-driven isometric diorama level.

@export var scene_id: StringName = &""
@export var scene_index: int = 0
@export var title: String = ""
@export var subtitle: String = ""
@export var shopkeeper_name: String = ""
@export var default_seed: int = 1001
@export var diorama_texture_path: String = ""
@export var diorama_world_size: Vector2 = Vector2(1400, 1400)
@export var map_pin_normalized: Vector2 = Vector2(0.5, 0.5)
@export var category_ids: PackedStringArray = PackedStringArray()
@export var target_item_count: int = 50
@export var initial_active_missions: int = 2
@export var max_active_missions: int = 3
@export var par_time_seconds: float = 150.0
@export var min_buried_ratio: float = 0.25
@export var max_solver_peak_bank: int = 5
@export var min_solver_peak_bank: int = 1
@export var clutter_scale: float = 0.28
@export var cluster_count: int = 6
@export var zones: Array[PlacementZoneData] = []
## Array of Dictionaries: [{"speaker": "Mina", "text": "..."}]
@export var intro_dialogue: Array = []
@export var midpoint_toast: String = ""
@export var outro_dialogue: Array = []
