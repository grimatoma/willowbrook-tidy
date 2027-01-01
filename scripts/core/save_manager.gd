extends Node

## Persists player progress, best Golf-Par scores, best times, and tinker settings to user://save.json.

const SAVE_PATH := "user://willowbrook_save.json"

var data: Dictionary = {
	"scenes": {},
	"settings": {
		"occlusion_threshold": 0.30,
		"show_timer": true,
		"sfx_enabled": true,
		"haptics_enabled": true,
		"debug_overlay": false,
	}
}


func _ready() -> void:
	load_save()


func load_save() -> void:
	if not FileAccess.file_exists(SAVE_PATH):
		return
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	if file == null:
		return
	var parsed = JSON.parse_string(file.get_as_text())
	if typeof(parsed) == TYPE_DICTIONARY:
		if parsed.has("scenes") and typeof(parsed["scenes"]) == TYPE_DICTIONARY:
			data["scenes"] = parsed["scenes"]
		if parsed.has("settings") and typeof(parsed["settings"]) == TYPE_DICTIONARY:
			for k in parsed["settings"].keys():
				data["settings"][k] = parsed["settings"][k]


func write_save() -> void:
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify(data, "\t"))


func get_setting(key: String, default_val: Variant) -> Variant:
	return data["settings"].get(key, default_val)


func set_setting(key: String, val: Variant) -> void:
	data["settings"][key] = val
	write_save()


func is_scene_unlocked(scene_index: int) -> bool:
	if scene_index <= 0:
		return true
	var prev_id := "scene_%d" % scene_index
	return is_scene_completed(prev_id)


func is_scene_completed(scene_id: String) -> bool:
	var entry: Dictionary = data["scenes"].get(scene_id, {})
	return bool(entry.get("completed", false))


func get_scene_record(scene_id: String) -> Dictionary:
	return data["scenes"].get(scene_id, {})


func record_scene_clear(scene_id: String, par_score: int, peak_bank: int, elapsed_sec: float, par_time_sec: float) -> void:
	var entry: Dictionary = data["scenes"].get(scene_id, {})
	var was_completed: bool = bool(entry.get("completed", false))
	entry["completed"] = true
	entry["clears"] = int(entry.get("clears", 0)) + 1

	if not was_completed or par_score < int(entry.get("best_par_score", 999)):
		entry["best_par_score"] = par_score
		entry["best_peak_bank"] = peak_bank
	if not was_completed or elapsed_sec < float(entry.get("best_time_sec", 999999.0)):
		entry["best_time_sec"] = elapsed_sec

	entry["earned_par_stamp"] = bool(entry.get("earned_par_stamp", false)) or (par_score <= 0)
	entry["earned_pace_stamp"] = bool(entry.get("earned_pace_stamp", false)) or (elapsed_sec <= par_time_sec)

	data["scenes"][scene_id] = entry
	write_save()


func reset_progress() -> void:
	data["scenes"] = {}
	write_save()
