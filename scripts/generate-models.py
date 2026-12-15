"""Generate low-poly, game-ready GLB storage assets using Blender 5.3.

Run headlessly from the project root:
    & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --python scripts/generate-models.py
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Iterable

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR = REPO_ROOT / "assets" / "models"


def srgb_to_linear(channel: float) -> float:
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str) -> tuple[float, float, float, float]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected 6-char hex color, got {hex_color!r}")
    r = srgb_to_linear(int(cleaned[0:2], 16) / 255.0)
    g = srgb_to_linear(int(cleaned[2:4], 16) / 255.0)
    b = srgb_to_linear(int(cleaned[4:6], 16) / 255.0)
    return (r, g, b, 1.0)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_pbr_material(
    name: str,
    hex_color: str,
    metallic: float = 0.0,
    roughness: float = 0.5,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = mat.node_tree.nodes.new(type="ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat_index: int,
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    sx, sy, sz = size
    rot_mat = Euler(rotation_euler, "XYZ").to_matrix().to_4x4()
    scale_mat = Matrix.Diagonal((sx, sy, sz, 1.0))
    trans_mat = Matrix.Translation(Vector(center))
    xform = trans_mat @ rot_mat @ scale_mat
    result = bmesh.ops.create_cube(bm, size=1.0, matrix=xform)
    verts_set = set(result["verts"])
    for face in bm.faces:
        if all(v in verts_set for v in face.verts):
            face.material_index = mat_index


def add_l_angle_post(
    bm: bmesh.types.BMesh,
    corner_x: float,
    corner_y: float,
    sign_x: float,
    sign_y: float,
    z_min: float,
    z_max: float,
    leg_width: float,
    thickness: float,
    mat_index: int,
) -> None:
    """Create a true L-angle steel upright prism flush with the corner bounds."""
    x0 = corner_x
    x1 = corner_x - sign_x * thickness
    x2 = corner_x - sign_x * leg_width
    y0 = corner_y
    y1 = corner_y - sign_y * thickness
    y2 = corner_y - sign_y * leg_width

    # 6 vertices forming an L profile in XY (clockwise/CCW depends on signs, recalc normals fixes)
    pts = [
        (x0, y0),
        (x2, y0),
        (x2, y1),
        (x1, y1),
        (x1, y2),
        (x0, y2),
    ]
    bot_verts = [bm.verts.new((px, py, z_min)) for px, py in pts]
    top_verts = [bm.verts.new((px, py, z_max)) for px, py in pts]

    # Side walls
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        f = bm.faces.new((bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]))
        f.material_index = mat_index

    # Split L-cap into 2 clean quads (no concave n-gons)
    # Quad A: (0,1,2,3), Quad B: (0,3,4,5)
    for cap_verts in (bot_verts, top_verts):
        f1 = bm.faces.new((cap_verts[0], cap_verts[1], cap_verts[2], cap_verts[3]))
        f2 = bm.faces.new((cap_verts[0], cap_verts[3], cap_verts[4], cap_verts[5]))
        f1.material_index = mat_index
        f2.material_index = mat_index


def add_strut_between(
    bm: bmesh.types.BMesh,
    p1: tuple[float, float, float],
    p2: tuple[float, float, float],
    thickness: float,
    depth: float,
    mat_index: int,
) -> None:
    v1 = Vector(p1)
    v2 = Vector(p2)
    delta = v2 - v1
    length = delta.length
    if length < 1e-5:
        return
    mid = (v1 + v2) * 0.5
    # Align local X along delta, keeping local Y along world Y for side truss bars
    angle_y = -math.atan2(delta.z, math.hypot(delta.x, delta.y))
    angle_z = math.atan2(delta.y, delta.x)
    add_box(
        bm,
        center=(mid.x, mid.y, mid.z),
        size=(length, depth, thickness),
        mat_index=mat_index,
        rotation_euler=(0.0, angle_y, angle_z),
    )


def finalize_and_export(
    name: str,
    bm: bmesh.types.BMesh,
    materials: Iterable[bpy.types.Material],
) -> tuple[int, int, tuple[float, float, float]]:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    for mat in materials:
        mesh.materials.append(mat)

    for poly in mesh.polygons:
        poly.use_smooth = False

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)

    # Count triangles on triangulated copy without altering exported mesh
    tri_bm = bmesh.new()
    tri_bm.from_mesh(mesh)
    bmesh.ops.triangulate(tri_bm, faces=tri_bm.faces[:])
    tri_count = len(tri_bm.faces)
    tri_bm.free()

    # Compute exact bounding dimensions in Blender space (X=width, Y=depth, Z=height)
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    dims = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    min_z = min(zs)
    if abs(min_z) > 1e-5:
        raise RuntimeError(f"{name}: expected bottom at z=0, got min_z={min_z:.5f}")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out_path = OUTPUT_DIR / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_texcoords=False,
    )
    byte_size = out_path.stat().st_size
    return byte_size, tri_count, dims


def build_rack() -> tuple[int, int, tuple[float, float, float]]:
    """2.80m X, 1.20m Y, 3.80m Z 3-Euro-pallet industrial Palettenregal with open ground bay."""
    clear_scene()
    upright_mat = create_pbr_material("RackUprightBlue", "#1E3A8A", metallic=0.60, roughness=0.38)
    brace_mat = create_pbr_material("RackGalvanizedSteel", "#94A3B8", metallic=0.75, roughness=0.35)
    beam_mat = create_pbr_material("RackSafetyOrange", "#EA580C", metallic=0.35, roughness=0.42)
    support_mat = create_pbr_material("RackSupportSteel", "#334155", metallic=0.65, roughness=0.40)
    yellow_mat = create_pbr_material("RackSafetyYellow", "#FACC15", metallic=0.05, roughness=0.45)

    bm = bmesh.new()
    h = 3.80
    frame_d = 1.10
    frame_hy = frame_d * 0.5  # 0.55m -> uprights span Y=[-0.55, +0.55] inside 1.20m bay
    post_w = 0.08
    post_d = 0.07
    upright_x = 1.36  # outer X = +/-1.40m (2.80m total), clear inner span = 2.64m
    foot_h = 0.015
    foot_d = 0.10

    # Left & right dark-blue upright frames with base footplates, horizontal struts & zig-zag bracing
    post_ys = [-(frame_hy - post_d * 0.5), frame_hy - post_d * 0.5]
    foot_ys = [-(frame_hy - foot_d * 0.5), frame_hy - foot_d * 0.5]
    for sx in (-1.0, 1.0):
        px = sx * upright_x
        for fy, py in zip(foot_ys, post_ys):
            add_box(
                bm,
                center=(px, fy, foot_h * 0.5),
                size=(post_w, foot_d, foot_h),
                mat_index=1,
            )
            add_box(
                bm,
                center=(px, py, foot_h + (h - foot_h) * 0.5),
                size=(post_w, post_d, h - foot_h),
                mat_index=0,
            )

        # Horizontal struts between front and back posts
        for cz in (0.25, 1.30, 2.55, 3.65):
            add_box(
                bm,
                center=(px, 0.0, cz),
                size=(0.036, frame_d - post_d * 2.0, 0.036),
                mat_index=1,
            )

        # Galvanized zig-zag diagonal bracing
        brace_y = frame_hy - post_d * 0.5
        brace_zs = (0.25, 0.80, 1.35, 1.95, 2.55, 3.10, 3.65)
        for idx in range(len(brace_zs) - 1):
            y1 = -brace_y if idx % 2 == 0 else brace_y
            y2 = brace_y if idx % 2 == 0 else -brace_y
            add_strut_between(
                bm,
                (px, y1, brace_zs[idx]),
                (px, y2, brace_zs[idx + 1]),
                thickness=0.026,
                depth=0.024,
                mat_index=1,
            )

    # Open ground bay: safety-yellow painted floor slot guide lines marking 3 x (0.80m x 1.20m) slots
    slot_xs = (-0.88, 0.0, 0.88)
    slot_w, slot_d = 0.80, 1.20
    line_w = 0.032
    line_h = 0.008
    line_z = 0.004
    for sx_pos in slot_xs:
        for sy in (-1.0, 1.0):
            add_box(
                bm,
                center=(sx_pos, sy * (slot_d * 0.5 - line_w * 0.5), line_z),
                size=(slot_w, line_w, line_h),
                mat_index=4,
            )
        for sx in (-1.0, 1.0):
            add_box(
                bm,
                center=(sx_pos + sx * (slot_w * 0.5 - line_w * 0.5), 0.0, line_z),
                size=(line_w, slot_d - line_w * 2.0, line_h),
                mat_index=4,
            )

    # 2 pairs of safety-orange box crossbeams (Level 2 top at z=1.30m, Level 3 top at z=2.55m)
    beam_span = 2.64
    beam_h = 0.11
    beam_d = 0.06
    beam_y = 0.50
    support_h = 0.04
    support_d = beam_d + beam_y * 2.0 - 0.02  # spans cleanly between front & back beams

    for top_z in (1.30, 2.55):
        beam_cz = top_z - beam_h * 0.5
        for sy in (-1.0, 1.0):
            add_box(
                bm,
                center=(0.0, sy * beam_y, beam_cz),
                size=(beam_span, beam_d, beam_h),
                mat_index=2,
            )
            # End connector plates hooking into upright frames
            for sx in (-1.0, 1.0):
                add_box(
                    bm,
                    center=(sx * (beam_span * 0.5 - 0.015), sy * beam_y, beam_cz),
                    size=(0.030, beam_d + 0.016, beam_h + 0.030),
                    mat_index=3,
                )

        # 3 dark-steel pallet support bars per level spanning front-to-back beam
        for sx_pos in slot_xs:
            add_box(
                bm,
                center=(sx_pos, 0.0, top_z - support_h * 0.5),
                size=(0.09, support_d, support_h),
                mat_index=3,
            )

    return finalize_and_export(
        "rack", bm, [upright_mat, brace_mat, beam_mat, support_mat, yellow_mat]
    )


def build_floor_bay() -> tuple[int, int, tuple[float, float, float]]:
    """2.80m X, 1.20m Y, 0.012m Z 3-Euro-pallet ground floor lane with safety-yellow lines."""
    clear_scene()
    yellow_mat = create_pbr_material("FloorBayYellow", "#FACC15", metallic=0.05, roughness=0.45)
    mat_fill = create_pbr_material("FloorBayMat", "#1E293B", metallic=0.05, roughness=0.85)

    bm = bmesh.new()
    w, d, h = 2.80, 1.20, 0.012
    hx, hy = w * 0.5, d * 0.5
    border_w = 0.05
    divider_w = 0.04
    inner_d = d - border_w * 2.0

    # Subtle dark-charcoal anti-slip mat fill (z = 0..0.006m, center z = 0.003m)
    add_box(
        bm,
        center=(0.0, 0.0, 0.003),
        size=(w - border_w * 2.0, inner_d, 0.006),
        mat_index=1,
    )

    # Crisp safety-yellow outer perimeter border (2.80m x 1.20m, z = 0..0.012m)
    for sy in (-1.0, 1.0):
        add_box(
            bm,
            center=(0.0, sy * (hy - border_w * 0.5), h * 0.5),
            size=(w, border_w, h),
            mat_index=0,
        )
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (hx - border_w * 0.5), 0.0, h * 0.5),
            size=(border_w, inner_d, h),
            mat_index=0,
        )

    # 2 internal vertical divider stripes between 3 parallel 0.80m slots (x = -0.88, 0, +0.88)
    for dx in (-0.44, 0.44):
        add_box(
            bm,
            center=(dx, 0.0, h * 0.5),
            size=(divider_w, inner_d, h),
            mat_index=0,
        )

    return finalize_and_export("floor-bay", bm, [yellow_mat, mat_fill])


def build_shelf() -> tuple[int, int, tuple[float, float, float]]:
    """1.60m X, 0.80m Y, 2.00m Z Euro-module workshop shelving open toward -Y (+Z in Three.js)."""
    clear_scene()
    slate_mat = create_pbr_material("ShelfSlate", "#334155", metallic=0.40, roughness=0.45)
    dark_slate_mat = create_pbr_material("ShelfDarkSlate", "#1E293B", metallic=0.35, roughness=0.50)
    emerald_mat = create_pbr_material("ShelfEmerald", "#059669", metallic=0.18, roughness=0.42)
    emerald_trim_mat = create_pbr_material("ShelfEmeraldTrim", "#047857", metallic=0.25, roughness=0.45)

    bm = bmesh.new()
    w, d, h = 1.60, 0.80, 2.00
    hx, hy = w / 2.0, d / 2.0
    panel_t = 0.040
    back_t = 0.030
    plinth_h = 0.080
    inner_w = w - panel_t * 2.0
    inner_d = d - back_t

    # Plinth base at z=0
    add_box(
        bm,
        center=(0.0, -0.015, plinth_h * 0.5),
        size=(inner_w, d - 0.05, plinth_h),
        mat_index=1,
    )

    # Left & right sturdy side panels
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (hx - panel_t * 0.5), 0.0, h * 0.5),
            size=(panel_t, d, h),
            mat_index=0,
        )

    # Back panel (+Y in Blender exports to -Z back in glTF +Y Up)
    add_box(
        bm,
        center=(0.0, hy - back_t * 0.5, h * 0.5),
        size=(inner_w, back_t, h),
        mat_index=1,
    )

    # 3 thick emerald shelf boards with front trim bars (-Y open front)
    shelf_zs = (0.24, 0.86, 1.48)
    for sz in shelf_zs:
        add_box(
            bm,
            center=(0.0, -back_t * 0.5, sz),
            size=(inner_w, inner_d, 0.036),
            mat_index=2,
        )
        add_box(
            bm,
            center=(0.0, -(hy - 0.012), sz - 0.004),
            size=(inner_w, 0.024, 0.044),
            mat_index=3,
        )

    # Top cabinet cap & front top lip edge
    add_box(
        bm,
        center=(0.0, -back_t * 0.5, h - 0.036),
        size=(inner_w, inner_d, 0.036),
        mat_index=0,
    )
    add_box(
        bm,
        center=(0.0, -(hy - 0.015), h - 0.012),
        size=(inner_w, 0.030, 0.024),
        mat_index=2,
    )

    return finalize_and_export(
        "shelf", bm, [slate_mat, dark_slate_mat, emerald_mat, emerald_trim_mat]
    )


def build_pallet() -> tuple[int, int, tuple[float, float, float]]:
    """0.80m X, 1.20m Y, 0.144m Z authentic EPAL 1 Euro-pallet (longitudinal storage orientation)."""
    clear_scene()
    wood_light = create_pbr_material("PalletPineLight", "#C28B4E", metallic=0.0, roughness=0.78)
    wood_mid = create_pbr_material("PalletPineMid", "#A87239", metallic=0.0, roughness=0.78)
    wood_block = create_pbr_material("PalletPineBlock", "#8C5A2B", metallic=0.0, roughness=0.78)

    bm = bmesh.new()
    w, d, h = 0.80, 1.20, 0.144
    runner_h = 0.022
    block_h = 0.078
    stringer_h = 0.022
    deck_h = h - (runner_h + block_h + stringer_h)  # 0.022m

    col_xs = (-0.35, 0.0, 0.35)
    row_ys = (-0.5275, 0.0, 0.5275)

    # 3 bottom runner boards along Y (0.10m x 1.20m x 0.022m)
    for rx in col_xs:
        add_box(bm, center=(rx, 0.0, runner_h * 0.5), size=(0.10, d, runner_h), mat_index=1)

    # 9 wooden spacer blocks (0.10m x 0.145m x 0.078m)
    z_block = runner_h + block_h * 0.5
    for rx in col_xs:
        for ry in row_ys:
            add_box(bm, center=(rx, ry, z_block), size=(0.10, 0.145, block_h), mat_index=2)

    # 3 transverse stringer boards along X (0.80m x 0.145m x 0.022m)
    z_stringer = runner_h + block_h + stringer_h * 0.5
    for ry in row_ys:
        add_box(bm, center=(0.0, ry, z_stringer), size=(w, 0.145, stringer_h), mat_index=1)

    # 5 top deck boards along Y (0.12m x 1.20m x 0.022m evenly spaced across X=[-0.34, +0.34])
    z_deck = runner_h + block_h + stringer_h + deck_h * 0.5
    deck_xs = (-0.34, -0.17, 0.0, 0.17, 0.34)
    for idx, px in enumerate(deck_xs):
        mat_idx = 0 if idx % 2 == 0 else 1
        add_box(bm, center=(px, 0.0, z_deck), size=(0.12, d, deck_h), mat_index=mat_idx)

    return finalize_and_export("pallet", bm, [wood_light, wood_mid, wood_block])


def build_bin() -> tuple[int, int, tuple[float, float, float]]:
    """0.80m X, 0.60m Y, 0.70m Z Half-Euro industrial crate with hollow interior & collar."""
    clear_scene()
    purple_main = create_pbr_material("BinPurple", "#7C3AED", metallic=0.05, roughness=0.50)
    purple_rim = create_pbr_material("BinPurpleRim", "#6D28D9", metallic=0.08, roughness=0.42)
    indigo_handle = create_pbr_material("BinIndigoHandle", "#4C1D95", metallic=0.10, roughness=0.55)

    bm = bmesh.new()
    w, d, h = 0.80, 0.60, 0.70
    body_w = 0.74
    body_d = 0.54
    wall_t = 0.045
    floor_t = 0.055
    rim_h = 0.065
    wall_h = h - rim_h

    # Bottom floor
    add_box(bm, center=(0.0, 0.0, floor_t * 0.5), size=(body_w, body_d, floor_t), mat_index=0)

    # 4 outer walls rising from floor_t to wall_h
    side_wall_h = wall_h - floor_t
    side_wall_z = floor_t + side_wall_h * 0.5
    inner_span_y = body_d - wall_t * 2.0

    for sy in (-1.0, 1.0):
        add_box(
            bm,
            center=(0.0, sy * (body_d * 0.5 - wall_t * 0.5), side_wall_z),
            size=(body_w, wall_t, side_wall_h),
            mat_index=0,
        )
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (body_w * 0.5 - wall_t * 0.5), 0.0, side_wall_z),
            size=(wall_t, inner_span_y, side_wall_h),
            mat_index=0,
        )

    # Reinforced upper collar rim (0.80m x 0.60m outer, hollow center)
    rim_t = 0.075
    rim_z = h - rim_h * 0.5
    for sy in (-1.0, 1.0):
        add_box(
            bm,
            center=(0.0, sy * (d * 0.5 - rim_t * 0.5), rim_z),
            size=(w, rim_t, rim_h),
            mat_index=1,
        )
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (w * 0.5 - rim_t * 0.5), 0.0, rim_z),
            size=(rim_t, d - rim_t * 2.0, rim_h),
            mat_index=1,
        )

    # Vertical structural side ribs (3 on front/back, 2 flanking carry handles on left/right)
    rib_h = wall_h - 0.04
    rib_z = 0.02 + rib_h * 0.5
    for offset_x in (-0.20, 0.0, 0.20):
        for sy in (-1.0, 1.0):
            add_box(
                bm,
                center=(offset_x, sy * (body_d * 0.5 + 0.008), rib_z),
                size=(0.04, 0.016, rib_h),
                mat_index=1,
            )
    for offset_y in (-0.16, 0.16):
        for sx in (-1.0, 1.0):
            add_box(
                bm,
                center=(sx * (body_w * 0.5 + 0.008), offset_y, rib_z),
                size=(0.016, 0.04, rib_h),
                mat_index=1,
            )

    # Recessed carry handles on left/right sides
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (body_w * 0.5 + 0.006), 0.0, 0.50),
            size=(0.014, 0.20, 0.075),
            mat_index=2,
        )
        add_box(
            bm,
            center=(sx * (body_w * 0.5 + 0.016), 0.0, 0.545),
            size=(0.022, 0.22, 0.024),
            mat_index=1,
        )

    return finalize_and_export("bin", bm, [purple_main, purple_rim, indigo_handle])


def build_tote() -> tuple[int, int, tuple[float, float, float]]:
    """0.74m X, 1.12m Y, 0.72m Z Euro-pallet stacked cargo load (2x2x2 corrugated cartons)."""
    clear_scene()
    cardboard_a = create_pbr_material("CargoCardboardA", "#D4954E", metallic=0.0, roughness=0.76)
    cardboard_b = create_pbr_material("CargoCardboardB", "#C2833E", metallic=0.0, roughness=0.78)
    tape_mat = create_pbr_material("CargoTape", "#854D0E", metallic=0.0, roughness=0.45)
    label_mat = create_pbr_material("CargoLabel", "#F8FAFC", metallic=0.0, roughness=0.65)
    strap_mat = create_pbr_material("CargoStrap", "#0F172A", metallic=0.15, roughness=0.42)

    bm = bmesh.new()
    w, d, h = 0.74, 1.12, 0.72
    gap_x = 0.012
    gap_y = 0.016
    gap_z = 0.006
    strap_t = 0.005

    bx = (w - gap_x) * 0.5  # 0.364m -> outer X = +/-0.370m (0.74m)
    by = (d - strap_t * 2.0 - gap_y) * 0.5  # 0.547m -> carton Y = +/-0.555m, strap Y = +/-0.560m (1.12m)
    bz = (h - strap_t - gap_z) * 0.5  # 0.3545m -> top carton = 0.715m, strap top = 0.720m

    xs = (-(bx * 0.5 + gap_x * 0.5), bx * 0.5 + gap_x * 0.5)
    ys = (-(by * 0.5 + gap_y * 0.5), by * 0.5 + gap_y * 0.5)
    zs = (bz * 0.5, bz + gap_z + bz * 0.5)

    # 2x2x2 tidy stacked corrugated cartons with subtle seams & alternating tones
    for zi, cz in enumerate(zs):
        for yi, cy in enumerate(ys):
            for xi, cx in enumerate(xs):
                mat_idx = 0 if (xi + yi + zi) % 2 == 0 else 1
                add_box(bm, center=(cx, cy, cz), size=(bx, by, bz), mat_index=mat_idx)

    # Top packing tape strips along Y on each of the 4 top cartons
    top_carton_z = zs[1] + bz * 0.5
    tape_h = 0.003
    for cx in xs:
        for cy in ys:
            add_box(
                bm,
                center=(cx, cy, top_carton_z + tape_h * 0.5),
                size=(0.052, by, tape_h),
                mat_index=2,
            )

    # White shipping labels on front (-Y) and back (+Y) cartons
    front_y = -(d * 0.5 - strap_t) - 0.0015
    back_y = (d * 0.5 - strap_t) + 0.0015
    for cx, cz in ((xs[0], zs[1]), (xs[1], zs[0])):
        add_box(bm, center=(cx, front_y, cz), size=(0.105, 0.003, 0.070), mat_index=3)
    for cx, cz in ((xs[0], zs[0]), (xs[1], zs[1])):
        add_box(bm, center=(cx, back_y, cz), size=(0.105, 0.003, 0.070), mat_index=3)

    # 2 dark strapping bands wrapping around both carton columns along Y and Z
    strap_w = 0.022
    for cx in xs:
        # Top strap (reaches z=0.720m)
        add_box(
            bm,
            center=(cx, 0.0, h - strap_t * 0.5),
            size=(strap_w, d, strap_t),
            mat_index=4,
        )
        # Front & back vertical straps (reach y=+/-0.560m, z=0..0.720m)
        for sy in (-1.0, 1.0):
            add_box(
                bm,
                center=(cx, sy * (d * 0.5 - strap_t * 0.5), h * 0.5),
                size=(strap_w, strap_t, h),
                mat_index=4,
            )

    return finalize_and_export(
        "tote", bm, [cardboard_a, cardboard_b, tape_mat, label_mat, strap_mat]
    )


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    builders = [build_rack, build_floor_bay, build_shelf, build_pallet, build_bin, build_tote]
    names = ["rack", "floor-bay", "shelf", "pallet", "bin", "tote"]

    print("=== Generating Euro-Standard GLB Storage Assets ===")
    for name, builder in zip(names, builders):
        byte_size, tri_count, dims = builder()
        print(
            f"[OK] {name}.glb | size={byte_size} bytes ({byte_size / 1024:.2f} KB) "
            f"| tris={tri_count} | dims=({dims[0]:.3f}m, {dims[1]:.3f}m, {dims[2]:.3f}m)"
        )


if __name__ == "__main__":
    main()
