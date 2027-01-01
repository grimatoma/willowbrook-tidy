class_name BankManager
extends Node

## Infinitely expandable holding Bank with concurrent Peak Golf-Par scoring (Par = 5).
## Starts at -5 (0 concurrent used) and rises only when peak concurrent occupancy increases.

signal bank_changed
signal overflow_expanded(new_peak_concurrent: int, new_par_score: int)

const PAR_SLOTS := 5

var items: Array[Dictionary] = [] # {"item_def": ItemDefinition, "category_id": StringName}
var peak_concurrent: int = 0
var total_overflow_taps: int = 0


func reset() -> void:
	items.clear()
	peak_concurrent = 0
	total_overflow_taps = 0
	bank_changed.emit()


func get_par_score() -> int:
	## Signed golf score relative to Par 5: -5 (0 peak), -2 (3 peak), E (5 peak), +1 (6 peak), etc.
	return peak_concurrent - PAR_SLOTS


func get_visible_slot_count() -> int:
	return maxi(PAR_SLOTS, items.size())


func add_item(item_def: ItemDefinition) -> int:
	## Appends item to Bank (expands infinitely past slot 5) and returns its assigned slot index.
	var slot_idx: int = items.size()
	items.append({
		"item_def": item_def,
		"category_id": item_def.category_id,
	})
	var was_peak: int = peak_concurrent
	if items.size() > peak_concurrent:
		peak_concurrent = items.size()
	if items.size() > PAR_SLOTS:
		total_overflow_taps += 1
		if peak_concurrent > was_peak:
			overflow_expanded.emit(peak_concurrent, get_par_score())
	bank_changed.emit()
	return slot_idx


func pop_matching_one(category_id: StringName) -> Dictionary:
	## Removes and returns {"index": int, "item_def": ItemDefinition} for the first matching item, or {}.
	for i in range(items.size()):
		if items[i]["category_id"] == category_id:
			var entry: Dictionary = items[i]
			items.remove_at(i)
			bank_changed.emit()
			return {"index": i, "item_def": entry["item_def"]}
	return {}
