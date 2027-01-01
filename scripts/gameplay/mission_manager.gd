class_name MissionManager
extends Node

## Tracks active category Mission Boxes and the deterministic upcoming mission queue.

signal missions_changed
signal mission_completed(slot_index: int, category_id: StringName)
signal all_missions_completed

var active_missions: Array[Dictionary] = [] # {"uid": int, "category_id": StringName, "target": int, "collected": int}
var _queue: Array[Dictionary] = []
var _next_queue_idx: int = 0
var _next_uid: int = 1
var _initial_slots: int = 2
var _max_slots: int = 3
var _completed_count: int = 0
var total_items_target: int = 0
var total_items_collected: int = 0


func setup(mission_queue: Array[Dictionary], initial_slots: int, max_slots: int) -> void:
	active_missions.clear()
	_queue.clear()
	_next_queue_idx = 0
	_next_uid = 1
	_initial_slots = initial_slots
	_max_slots = max_slots
	_completed_count = 0
	total_items_target = 0
	total_items_collected = 0

	for m in mission_queue:
		var t: int = int(m["target"])
		total_items_target += t
		_queue.append({
			"uid": _next_uid,
			"category_id": m["category_id"],
			"target": t,
			"collected": 0,
		})
		_next_uid += 1

	_refill_slots()
	missions_changed.emit()


func find_active_mission_index(category_id: StringName) -> int:
	for i in range(active_missions.size()):
		if active_missions[i]["category_id"] == category_id and active_missions[i]["collected"] < active_missions[i]["target"]:
			return i
	return -1


func get_remaining_needed(slot_index: int) -> int:
	if slot_index < 0 or slot_index >= active_missions.size():
		return 0
	return maxi(0, int(active_missions[slot_index]["target"]) - int(active_missions[slot_index]["collected"]))


func record_delivery(slot_index: int) -> bool:
	## Increments mission progress. Returns true if that mission box just completed.
	if slot_index < 0 or slot_index >= active_missions.size():
		return false
	active_missions[slot_index]["collected"] += 1
	total_items_collected += 1
	var done: bool = active_missions[slot_index]["collected"] >= active_missions[slot_index]["target"]
	if done:
		var finished_cat: StringName = active_missions[slot_index]["category_id"]
		active_missions.remove_at(slot_index)
		_completed_count += 1
		_refill_slots()
		mission_completed.emit(slot_index, finished_cat)
		missions_changed.emit()
		if active_missions.is_empty() and _next_queue_idx >= _queue.size():
			all_missions_completed.emit()
		return true

	missions_changed.emit()
	return false


func get_remaining_queue_count() -> int:
	return maxi(0, _queue.size() - _next_queue_idx)


func _refill_slots() -> void:
	var cap: int = _max_slots if _completed_count >= 1 else _initial_slots
	while active_missions.size() < cap and _next_queue_idx < _queue.size():
		active_missions.append(_queue[_next_queue_idx])
		_next_queue_idx += 1
