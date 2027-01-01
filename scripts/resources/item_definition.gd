class_name ItemDefinition
extends Resource

## Defines a single distinct object sprite belonging to a semantic category.

@export var id: StringName = &""
@export var display_name: String = ""
@export var category_id: StringName = &""
@export var texture: Texture2D
@export var base_scale: float = 1.0
@export var max_tilt_deg: float = 20.0
@export var is_bulky_blocker: bool = false
@export var opaque_ratio: float = 0.5

## Cached downscaled alpha mask (<= 64px max dimension) for fast opaque-pixel occlusion & hit testing.
var _mask_ready: bool = false
var _bitmap: BitMap
var _mask_size: Vector2i = Vector2i.ZERO
var _tex_size: Vector2 = Vector2.ONE
## Local sprite-centered coordinates (in texture pixels) of stratified opaque sample pixels.
var _opaque_samples: PackedVector2Array = PackedVector2Array()
var _opaque_count: int = 0


func ensure_mask_cached(alpha_threshold: float = 0.15, max_mask_dim: int = 48, max_samples: int = 128) -> void:
	if _mask_ready:
		return
	if texture == null:
		_mask_ready = true
		return
	var img: Image = texture.get_image()
	build_mask_from_image(img, alpha_threshold, max_mask_dim, max_samples)


func build_mask_from_image(img: Image, alpha_threshold: float = 0.15, max_mask_dim: int = 48, max_samples: int = 128) -> void:
	_mask_ready = true
	if img == null or img.is_empty():
		return
	if img.is_compressed():
		img = img.duplicate()
		img.decompress()

	_tex_size = Vector2(img.get_width(), img.get_height())
	var scale_down: float = minf(1.0, float(max_mask_dim) / maxf(_tex_size.x, _tex_size.y))
	var mw: int = maxi(4, int(round(_tex_size.x * scale_down)))
	var mh: int = maxi(4, int(round(_tex_size.y * scale_down)))

	var small_img: Image = img.duplicate()
	if mw != img.get_width() or mh != img.get_height():
		small_img.resize(mw, mh, Image.INTERPOLATE_BILINEAR)

	_bitmap = BitMap.new()
	_bitmap.create_from_image_alpha(small_img, alpha_threshold)
	_mask_size = _bitmap.get_size()

	# Collect all opaque coordinates in mask space, then stratify down to max_samples (<= 128)
	# so occlusion math ONLY ever samples real opaque object pixels (zero transparent square padding!).
	var all_opaque: Array[Vector2i] = []
	for y in range(_mask_size.y):
		for x in range(_mask_size.x):
			if _bitmap.get_bit(x, y):
				all_opaque.append(Vector2i(x, y))

	_opaque_count = all_opaque.size()
	if _opaque_count == 0:
		return

	var step: float = maxf(1.0, float(_opaque_count) / float(max_samples))
	var samples := PackedVector2Array()
	var cursor: float = 0.0
	var half_tex := _tex_size * 0.5
	while int(cursor) < _opaque_count and samples.size() < max_samples:
		var pt: Vector2i = all_opaque[int(cursor)]
		var u: float = (float(pt.x) + 0.5) / float(_mask_size.x)
		var v: float = (float(pt.y) + 0.5) / float(_mask_size.y)
		samples.append(Vector2(u * _tex_size.x - half_tex.x, v * _tex_size.y - half_tex.y))
		cursor += step

	_opaque_samples = samples


func is_local_point_opaque(local_pos: Vector2) -> bool:
	ensure_mask_cached()
	if _bitmap == null or _mask_size.x <= 0 or _mask_size.y <= 0:
		return false
	var half_tex := _tex_size * 0.5
	var u: float = (local_pos.x + half_tex.x) / _tex_size.x
	var v: float = (local_pos.y + half_tex.y) / _tex_size.y
	if u < 0.0 or u >= 1.0 or v < 0.0 or v >= 1.0:
		return false
	var mx: int = clampi(int(u * float(_mask_size.x)), 0, _mask_size.x - 1)
	var my: int = clampi(int(v * float(_mask_size.y)), 0, _mask_size.y - 1)
	return _bitmap.get_bit(mx, my)


func get_opaque_samples() -> PackedVector2Array:
	ensure_mask_cached()
	return _opaque_samples


func get_texture_size() -> Vector2:
	ensure_mask_cached()
	return _tex_size
