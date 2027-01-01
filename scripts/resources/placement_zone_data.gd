class_name PlacementZoneData
extends Resource

## An isometric flat surface polygon on a diorama where clutter piles may spawn.

@export var zone_id: StringName = &""
@export var polygon: PackedVector2Array = PackedVector2Array()
@export var elevation_layer: int = 0
@export var max_stack_height: int = 4
## Dictionary mapping StringName(category_id) -> float weight (default 1.0)
@export var category_affinities: Dictionary = {}
@export var weight: float = 1.0
