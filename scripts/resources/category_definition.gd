class_name CategoryDefinition
extends Resource

## Defines a semantic hidden-object category backed by a multi-variant sprite sheet.

@export var id: StringName = &""
@export var display_name: String = ""
@export var hint_description: String = ""
@export var accent_color: Color = Color(0.92, 0.55, 0.48)
@export var icon: Texture2D
@export var sprite_sheet: Texture2D
@export var items: Array[ItemDefinition] = []
@export var exclusive_with: Array[StringName] = []
