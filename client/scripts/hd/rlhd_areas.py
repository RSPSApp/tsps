"""Resolve RLHD's named, region, and literal tile bounds."""

from functools import cache


def box(x1, y1, x2, y2, p1=0, p2=3):
    return [min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2), min(p1, p2), max(p1, p2)]


def tile_box(values):
    match values:
        case [x, y]:
            return box(x, y, x, y)
        case [x, y, plane]:
            return box(x, y, x, y, plane, plane)
        case [x1, y1, x2, y2]:
            return box(x1, y1, x2, y2)
        case [x1, y1, x2, y2, plane]:
            return box(x1, y1, x2, y2, plane, plane)
        case [x1, y1, p1, x2, y2, p2]:
            return box(x1, y1, x2, y2, p1, p2)
        case _:
            raise ValueError(f'Unexpected area box {values}')


def region_box(region1, region2=None, p1=0, p2=None):
    region2 = region1 if region2 is None else region2
    p2 = (3 if p1 == 0 else p1) if p2 is None else p2
    x1, x2 = sorted([region1 >> 8, region2 >> 8])
    y1, y2 = sorted([region1 & 255, region2 & 255])
    return box(x1 * 64, y1 * 64, (x2 + 1) * 64 - 1, (y2 + 1) * 64 - 1, p1, p2)


def area_resolvers(source_areas):
    areas = {}
    for area in source_areas:
        areas.setdefault(area['name'], area)

    @cache
    def boxes(name):
        return area_boxes(areas[name])

    def expand_aabbs(entries):
        result = []
        for entry in entries:
            if entry is not None:
                result.extend(boxes(entry) if isinstance(entry, str) else [tile_box(entry)])
        return result

    def area_boxes(area):
        result = expand_aabbs(area.get('aabbs', []))
        result.extend(region_box(region) for region in area.get('regions', []))
        for dimensions in area.get('regionBoxes', []):
            if len(dimensions) == 3:
                dimensions = [*dimensions, dimensions[2]]
            result.append(region_box(*dimensions))
        for child in area.get('areas', []):
            # RLHD ignores absent nested references while normalizing named areas.
            if child in areas:
                result.extend(boxes(child))
        return result

    return boxes, area_boxes, expand_aabbs
