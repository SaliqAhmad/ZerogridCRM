"""Company selection policy keyed by outdoor model, independent of catalog IDs."""
import re


def cold_climate(model):
    return (model.startswith("BOHA-") or model.endswith("CSXHD")
            or re.fullmatch(r"AOUH\d+KWAH\d+", model) is not None)


def climate_allowed(model, design_f):
    return design_f is None or design_f > 17 or cold_climate(model)


def max_ports(model):
    if re.search(r"(?:^|-)AAS\d+", model):
        return 1
    match = re.search(r"(?:^|-)AAM(018|027|036|048)(?:-|$)", model)
    if match:
        return {"018": 2, "027": 3, "036": 4, "048": 5}[match[1]]
    return {"AOUH18KWAH2": 2, "AOUH24KWAH3": 3, "AOUH36KWAH4": 4}.get(model, 0)
