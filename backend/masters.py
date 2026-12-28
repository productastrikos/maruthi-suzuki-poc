"""Central master lists (REQ001-009): outlet formats, outlets, bay types, bays, machine types, maintenance task templates
and which machine types each outlet format must or may have. Owned by the Network Admin; every upload is validated,
previewed and published as a new dated version. Also builds the demo dealer network used by the HO / RO / dealer views.

All rows seeded here are illustrative demo data (MSIL's real lists are confidential).
"""
import json
import math
import random
import re
import time

from shared.registry import PILOT_SITE
from .db import Database
from .xlsx import read_xlsx, write_xlsx

DAY = 86400
PILOT_OUTLET = "S01-01"
PILOT_DEALER = "S01"

FORMATS = [  # code, name, note
    ("ARENA", "Main workshop (ARENA)", ""),
    ("EXT", "E - Workshop", ""),
    ("RURAL", "R - Outlet", ""),
    ("NEXA", "NEXA workshop", ""),
    ("NEXA_RURAL", "NEXA Rural", ""),
    ("MSSSP", "Maruti Suzuki Sales and Service Point (MSSSP)", ""),
    ("MASS", "MASS", "Scope to confirm (outside the BRD user count)"),
    ("SOW", "Service on Wheels", "Scope to confirm (outside the BRD user count)"),
    ("BOW", "Bodyshop on Wheels", "Scope to confirm (outside the BRD user count)"),
    ("PND", "Pick-up and drop", "Scope to confirm: may have no equipment"),
    ("QUICK", "Quickstop", "Scope to confirm (outside the BRD user count)"),
]
BAY_TYPES = [("EXP", "Express"), ("TECH", "Tech (mechanical / general repair)"), ("DIAG", "Diagnostic"),
             ("BODY", "Body shop (denting / preparation / paint booth)"), ("ALIGN", "Wheel alignment / tyre"), ("WASH", "Washing"),
             ("PARK", "Parking"), ("ELEC", "Electrician bay"), ("TWO_TECH", "Two-tech bay")]

# type_code, category, name, variants, importance, calibration, iot kit, icon id, typical AMC price (Rs / year)
TYPES = [
    ("LIFT-2P", "Vehicle lift", "Two-post lift", "Electro-mechanical|Electro-hydraulic", "Very important", False, True, "lift-2p", 25000),
    ("LIFT-4P", "Vehicle lift", "Four-post lift", "", "Very important", False, False, "lift-4p", 25000),
    ("LIFT-SC", "Vehicle lift", "Scissor lift", "", "Very important", False, False, "lift-sc", 22000),
    ("COMP", "Workshop machinery", "Air compressor", "Screw|Reciprocating", "Very important", False, False, "comp", 30000),
    ("EGA-4G", "Emission testing", "Exhaust gas analyser (PUC)", "4-gas|5-gas", "Very important", True, False, "gas", 18000),
    ("ALIGN", "Wheel alignment", "Wheel aligner", "3D|CCD", "Very important", True, False, "align", 35000),
    ("BAL", "Wheel balancing", "Wheel balancer", "", "Normal", True, False, "balance", 12000),
    ("TYRE", "Tyre changer", "Tyre changer", "Swing-arm|Tilt-back", "Normal", False, False, "tyre", 10000),
    ("N2", "Tyre service", "Nitrogen tyre inflator", "", "Normal", False, False, "n2", 8000),
    ("BATT", "Electrical", "Battery charger / tester", "", "Normal", False, False, "batt", 6000),
    ("WRENCH", "Hand tools", "Power / impact wrench", "Pneumatic|Battery", "Normal", True, False, "wrench", 9000),
    ("OIL", "Lubrication", "Engine oil dispenser", "Pneumatic|Electric", "Normal", False, False, "oil", 7000),
]
CAT_TO_TYPE = {t[7]: t[0] for t in TYPES}

# type_code, task, task type, frequency, reminder days, done by, mandatory evidence
TASKS = [
    ("LIFT-2P", "Pre-use check: arms, arm locks and safety latches", "Inspection", "Daily", 0, "In-house", "Photo+Checklist"),
    ("LIFT-2P", "Clean lead screws and carriage slides", "Preventive", "Weekly", 1, "In-house", "Photo+Checklist"),
    ("LIFT-2P", "Grease lead screws; check arm locks and limit switches", "Preventive", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("LIFT-2P", "Lifting-nut wear, drive belt tension, anchor bolts, electrical check", "Inspection", "Quarterly", 7, "In-house", "Photo+Checklist"),
    ("LIFT-2P", "Load test and safety certificate", "Inspection", "Yearly", 30, "Outside company", "Certificate"),
    ("LIFT-4P", "Cables, sheaves and locks check", "Inspection", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("LIFT-4P", "Load test and safety certificate", "Inspection", "Yearly", 30, "Outside company", "Certificate"),
    ("LIFT-SC", "Hydraulic hoses and safety locks check", "Inspection", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("LIFT-SC", "Load test and safety certificate", "Inspection", "Yearly", 30, "Outside company", "Certificate"),
    ("COMP", "Drain receiver, check oil level", "Preventive", "Daily", 0, "In-house", "Photo+Checklist"),
    ("COMP", "Oil, oil filter and separator change", "Part replacement", "Quarterly", 7, "Outside company", "Bill"),
    ("COMP", "Safety valve test", "Inspection", "Yearly", 30, "Outside company", "Certificate"),
    ("EGA-4G", "Annual NABL calibration certificate", "Calibration", "Yearly", 30, "Outside company", "Certificate"),
    ("EGA-4G", "Check visit: leak test, HC residue and zero check", "Inspection", "Half-yearly", 14, "Outside company", "Bill"),
    ("ALIGN", "Camera lens and target cleaning", "Preventive", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("ALIGN", "Field calibration check", "Calibration", "Quarterly", 7, "Outside company", "Certificate"),
    ("BAL", "Self-calibration with test weight", "Calibration", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("BAL", "Shaft and flange cleaning and lubrication", "Preventive", "Half-yearly", 14, "Outside company", "Bill"),
    ("TYRE", "Lubricate mount head and clamps", "Preventive", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("TYRE", "Pneumatic check", "Inspection", "Quarterly", 7, "In-house", "Photo+Checklist"),
    ("N2", "Membrane and filter check", "Preventive", "Quarterly", 7, "In-house", "Photo+Checklist"),
    ("BATT", "Lead and clamp inspection", "Inspection", "Monthly", 3, "In-house", "Photo+Checklist"),
    ("WRENCH", "Torque calibration", "Calibration", "Half-yearly", 14, "Outside company", "Certificate"),
    ("OIL", "Meter accuracy check", "Calibration", "Quarterly", 7, "In-house", "Photo+Checklist"),
]
EVERY_DAYS = {"Daily": 1, "Weekly": 7, "Monthly": 30, "Quarterly": 91, "Half-yearly": 182, "Yearly": 365}
TASK_TYPES = ("Preventive", "Inspection", "Calibration", "Part replacement")
DONE_BY = ("In-house", "Outside company")
EVIDENCE = ("Bill", "Certificate", "Photo+Checklist")
IMPORTANCE = ("Normal", "Very important")

# which machine types each format must (Mandatory:<min qty>) or may (Optional) have; anything missing is N/A
_M = "Mandatory"
APPLY = {
    "ARENA": {"LIFT-2P": f"{_M}:2", "LIFT-4P": "Optional", "LIFT-SC": "Optional", "COMP": "Optional", "EGA-4G": f"{_M}:1", "ALIGN": f"{_M}:1",
              "BAL": f"{_M}:1", "TYRE": f"{_M}:1", "N2": "Optional", "BATT": f"{_M}:1", "WRENCH": f"{_M}:2", "OIL": f"{_M}:1"},
    "EXT": {"LIFT-2P": f"{_M}:2", "COMP": f"{_M}:1", "TYRE": "Optional", "BAL": "Optional", "ALIGN": "Optional", "N2": "Optional",
            "BATT": f"{_M}:1", "WRENCH": f"{_M}:1", "OIL": "Optional", "EGA-4G": "Optional"},
    "RURAL": {"LIFT-2P": f"{_M}:1", "COMP": f"{_M}:1", "BATT": f"{_M}:1", "WRENCH": f"{_M}:1", "TYRE": "Optional", "BAL": "Optional",
              "ALIGN": f"{_M}:1", "EGA-4G": "Optional", "N2": "Optional", "OIL": "Optional"},
    "NEXA": {"LIFT-2P": f"{_M}:2", "LIFT-4P": "Optional", "LIFT-SC": "Optional", "COMP": "Optional", "EGA-4G": f"{_M}:1",
             "ALIGN": f"{_M}:1", "BAL": f"{_M}:1", "TYRE": f"{_M}:1", "N2": f"{_M}:1", "BATT": f"{_M}:1", "WRENCH": f"{_M}:2",
             "OIL": f"{_M}:1"},
    "NEXA_RURAL": {"LIFT-2P": f"{_M}:1", "COMP": f"{_M}:1", "BATT": f"{_M}:1", "WRENCH": f"{_M}:1", "OIL": "Optional"},
    "MASS": {"LIFT-2P": f"{_M}:1", "COMP": f"{_M}:1", "WRENCH": f"{_M}:1", "BATT": "Optional", "TYRE": "Optional", "EGA-4G": "Optional",
             "ALIGN": f"{_M}:1", "BAL": "Optional", "OIL": "Optional", "N2": "Optional"},
    "SOW": {"BATT": f"{_M}:1", "WRENCH": f"{_M}:1", "OIL": "Optional", "COMP": "Optional"},
    "BOW": {"COMP": f"{_M}:1", "WRENCH": "Optional"},
    "PND": {},
    "QUICK": {"WRENCH": f"{_M}:1", "BATT": f"{_M}:1", "OIL": "Optional"},
}

ROS = [  # id, name, state, region, lat, lng
    ("RO-DEL", "Delhi", "Delhi", "North", 28.61, 77.21), ("RO-CHD", "Chandigarh", "Chandigarh", "North", 30.73, 76.78),
    ("RO-JAI", "Jaipur", "Rajasthan", "North", 26.91, 75.79), ("RO-LKO", "Lucknow", "Uttar Pradesh", "North", 26.85, 80.95),
    ("RO-DDN", "Dehradun", "Uttarakhand", "North", 30.32, 78.03), ("RO-BLR", "Bengaluru", "Karnataka", "South", 12.97, 77.59),
    ("RO-MAA", "Chennai", "Tamil Nadu", "South", 13.08, 80.27), ("RO-HYD", "Hyderabad", "Telangana", "South", 17.39, 78.49),
    ("RO-COK", "Kochi", "Kerala", "South", 9.93, 76.27), ("RO-VGA", "Vijayawada", "Andhra Pradesh", "South", 16.51, 80.65),
    ("RO-CCU", "Kolkata", "West Bengal", "East", 22.57, 88.36), ("RO-BBI", "Bhubaneswar", "Odisha", "East", 20.3, 85.82),
    ("RO-GAU", "Guwahati", "Assam", "East", 26.14, 91.74), ("RO-PAT", "Patna", "Bihar", "East", 25.59, 85.14),
    ("RO-BOM", "Mumbai", "Maharashtra", "West", 19.08, 72.88), ("RO-PNQ", "Pune", "Maharashtra", "West", 18.52, 73.86),
    ("RO-AMD", "Ahmedabad", "Gujarat", "West", 23.02, 72.57), ("RO-IDR", "Indore", "Madhya Pradesh", "Central", 22.72, 75.86),
    ("RO-NAG", "Nagpur", "Maharashtra", "Central", 21.15, 79.09),
]
REGIONS = ["North", "South", "East", "West", "Central"]
# Real towns served by each regional office: locality, state, lat, lng (inland points, checked against the official India outline
# and the state boundaries in frontend/public/maps/india_official.geojson by tests/check_map_points.py). The first entry is the
# RO city itself, where every dealer group's "Central" outlet sits; the other outlets are spread over the remaining towns.
RO_TOWNS = {
    "RO-DEL": [("Delhi", "Delhi", 28.6280, 77.2080), ("Dwarka", "Delhi", 28.5921, 77.0460), ("Rohini", "Delhi", 28.7383, 77.0822),
               ("Gurugram", "Haryana", 28.4595, 77.0266), ("Noida", "Uttar Pradesh", 28.5355, 77.3910),
               ("Faridabad", "Haryana", 28.4089, 77.3178), ("Ghaziabad", "Uttar Pradesh", 28.6692, 77.4538),
               ("Sonipat", "Haryana", 28.9931, 77.0151), ("Rohtak", "Haryana", 28.8955, 76.6066), ("Meerut", "Uttar Pradesh", 28.9845, 77.7064),
               ("Panipat", "Haryana", 29.3909, 76.9635), ("Okhla", "Delhi", 28.5470, 77.2730)],
    "RO-CHD": [("Chandigarh", "Chandigarh", 30.7333, 76.7794), ("Mohali", "Punjab", 30.6900, 76.7000), ("Panchkula", "Haryana", 30.7000, 76.8750),
               ("Ludhiana", "Punjab", 30.9010, 75.8573), ("Patiala", "Punjab", 30.3398, 76.3869), ("Ambala", "Haryana", 30.3782, 76.7767),
               ("Jalandhar", "Punjab", 31.3260, 75.5762), ("Amritsar", "Punjab", 31.6340, 74.8723), ("Shimla", "Himachal Pradesh", 31.1048, 77.1734),
               ("Kurukshetra", "Haryana", 29.9695, 76.8783), ("Bathinda", "Punjab", 30.2110, 74.9455)],
    "RO-JAI": [("Jaipur", "Rajasthan", 26.9124, 75.7873), ("Ajmer", "Rajasthan", 26.4499, 74.6399), ("Kota", "Rajasthan", 25.2138, 75.8648),
               ("Jodhpur", "Rajasthan", 26.2389, 73.0243), ("Udaipur", "Rajasthan", 24.5854, 73.7125), ("Bikaner", "Rajasthan", 28.0229, 73.3119),
               ("Alwar", "Rajasthan", 27.5530, 76.6346), ("Sikar", "Rajasthan", 27.6094, 75.1399), ("Bhilwara", "Rajasthan", 25.3407, 74.6313),
               ("Tonk", "Rajasthan", 26.1664, 75.7885)],
    "RO-LKO": [("Lucknow", "Uttar Pradesh", 26.8467, 80.9462), ("Kanpur", "Uttar Pradesh", 26.4499, 80.3319),
               ("Varanasi", "Uttar Pradesh", 25.3176, 82.9739), ("Prayagraj", "Uttar Pradesh", 25.4358, 81.8463),
               ("Gorakhpur", "Uttar Pradesh", 26.7606, 83.3732), ("Ayodhya", "Uttar Pradesh", 26.7922, 82.1998),
               ("Bareilly", "Uttar Pradesh", 28.3670, 79.4304), ("Agra", "Uttar Pradesh", 27.1767, 78.0081),
               ("Sitapur", "Uttar Pradesh", 27.5680, 80.6790), ("Rae Bareli", "Uttar Pradesh", 26.2309, 81.2331)],
    "RO-DDN": [("Dehradun", "Uttarakhand", 30.3165, 78.0322), ("Haridwar", "Uttarakhand", 29.9457, 78.1642), ("Roorkee", "Uttarakhand", 29.8543, 77.8880),
               ("Rishikesh", "Uttarakhand", 30.0869, 78.2676), ("Haldwani", "Uttarakhand", 29.2183, 79.5130), ("Rudrapur", "Uttarakhand", 28.9900, 79.4150),
               ("Kashipur", "Uttarakhand", 29.2104, 78.9619), ("Kotdwar", "Uttarakhand", 29.7462, 78.5225), ("Vikasnagar", "Uttarakhand", 30.4686, 77.7739),
               ("Nainital", "Uttarakhand", 29.3803, 79.4636)],
    "RO-BLR": [("Bengaluru", "Karnataka", 12.9716, 77.5946), ("Jayanagar", "Karnataka", 12.9250, 77.5938), ("Malleshwaram", "Karnataka", 13.0035, 77.5710),
               ("Indiranagar", "Karnataka", 12.9784, 77.6408), ("Marathahalli", "Karnataka", 12.9569, 77.7011), ("Hosakote", "Karnataka", 13.0707, 77.7982),
               ("Devanahalli", "Karnataka", 13.2437, 77.7172), ("Ramanagara", "Karnataka", 12.7209, 77.2799), ("Kolar", "Karnataka", 13.1362, 78.1291),
               ("Mandya", "Karnataka", 12.5218, 76.8951), ("Hassan", "Karnataka", 13.0072, 76.0962), ("Chikkaballapur", "Karnataka", 13.4355, 77.7315)],
    "RO-MAA": [("Chennai", "Tamil Nadu", 13.0500, 80.2100), ("Ambattur", "Tamil Nadu", 13.1143, 80.1548), ("Porur", "Tamil Nadu", 13.0382, 80.1565),
               ("Tambaram", "Tamil Nadu", 12.9249, 80.1000), ("Sriperumbudur", "Tamil Nadu", 12.9675, 79.9419),
               ("Chengalpattu", "Tamil Nadu", 12.6921, 79.9707), ("Kanchipuram", "Tamil Nadu", 12.8342, 79.7036), ("Vellore", "Tamil Nadu", 12.9165, 79.1325),
               ("Tiruvallur", "Tamil Nadu", 13.1231, 79.9120), ("Arakkonam", "Tamil Nadu", 13.0843, 79.6706), ("Guindy", "Tamil Nadu", 13.0067, 80.2006)],
    "RO-HYD": [("Hyderabad", "Telangana", 17.3850, 78.4867), ("Secunderabad", "Telangana", 17.4399, 78.4983), ("Kukatpally", "Telangana", 17.4948, 78.3996),
               ("LB Nagar", "Telangana", 17.3457, 78.5522), ("Warangal", "Telangana", 17.9689, 79.5941), ("Karimnagar", "Telangana", 18.4386, 79.1288),
               ("Nizamabad", "Telangana", 18.6725, 78.0941), ("Sangareddy", "Telangana", 17.6140, 78.0816), ("Mahbubnagar", "Telangana", 16.7488, 77.9855),
               ("Nalgonda", "Telangana", 17.0575, 79.2671), ("Siddipet", "Telangana", 18.1018, 78.8520)],
    "RO-COK": [("Kochi", "Kerala", 10.0159, 76.3200), ("Aluva", "Kerala", 10.1076, 76.3516), ("Thrissur", "Kerala", 10.5276, 76.2144),
               ("Kottayam", "Kerala", 9.5916, 76.5222), ("Palakkad", "Kerala", 10.7867, 76.6548), ("Muvattupuzha", "Kerala", 9.9894, 76.5790),
               ("Perumbavoor", "Kerala", 10.1155, 76.4770), ("Angamaly", "Kerala", 10.1960, 76.3860), ("Thiruvananthapuram", "Kerala", 8.5241, 76.9566),
               ("Kollam", "Kerala", 8.8932, 76.6341), ("Kozhikode", "Kerala", 11.2588, 75.8004), ("Pathanamthitta", "Kerala", 9.2648, 76.7870)],
    "RO-VGA": [("Vijayawada", "Andhra Pradesh", 16.5062, 80.6480), ("Guntur", "Andhra Pradesh", 16.3067, 80.4365), ("Eluru", "Andhra Pradesh", 16.7107, 81.0952),
               ("Rajahmundry", "Andhra Pradesh", 17.0005, 81.8040), ("Ongole", "Andhra Pradesh", 15.5057, 80.0499), ("Tenali", "Andhra Pradesh", 16.2430, 80.6400),
               ("Nellore", "Andhra Pradesh", 14.4426, 79.9865), ("Gudivada", "Andhra Pradesh", 16.4350, 80.9930), ("Narasaraopet", "Andhra Pradesh", 16.2350, 80.0490),
               ("Kakinada", "Andhra Pradesh", 16.9891, 82.2175)],
    "RO-CCU": [("Kolkata", "West Bengal", 22.5726, 88.3639), ("Howrah", "West Bengal", 22.5958, 88.2636), ("Salt Lake", "West Bengal", 22.5867, 88.4171),
               ("Durgapur", "West Bengal", 23.5204, 87.3119), ("Asansol", "West Bengal", 23.6739, 86.9524), ("Kharagpur", "West Bengal", 22.3460, 87.2320),
               ("Barasat", "West Bengal", 22.7230, 88.4800), ("Bardhaman", "West Bengal", 23.2324, 87.8615), ("Krishnanagar", "West Bengal", 23.4058, 88.4900),
               ("Siliguri", "West Bengal", 26.7271, 88.3953), ("Haldia", "West Bengal", 22.0667, 88.0698)],
    "RO-BBI": [("Bhubaneswar", "Odisha", 20.2961, 85.8245), ("Cuttack", "Odisha", 20.4625, 85.8830), ("Berhampur", "Odisha", 19.3149, 84.7941),
               ("Sambalpur", "Odisha", 21.4669, 83.9812), ("Rourkela", "Odisha", 22.2604, 84.8536), ("Balasore", "Odisha", 21.4942, 86.9317),
               ("Angul", "Odisha", 20.8400, 85.1000), ("Jajpur", "Odisha", 20.8500, 86.3333), ("Khordha", "Odisha", 20.1820, 85.6180),
               ("Puri", "Odisha", 19.8235, 85.8212)],
    "RO-GAU": [("Guwahati", "Assam", 26.1800, 91.7500), ("Jorhat", "Assam", 26.7509, 94.2037), ("Dibrugarh", "Assam", 27.4728, 94.9120),
               ("Tezpur", "Assam", 26.6528, 92.7926), ("Nagaon", "Assam", 26.3464, 92.6840), ("Silchar", "Assam", 24.8333, 92.7789),
               ("Bongaigaon", "Assam", 26.4766, 90.5583), ("Nalbari", "Assam", 26.4446, 91.4390), ("Barpeta", "Assam", 26.3230, 91.0060),
               ("Sivasagar", "Assam", 26.9826, 94.6425)],
    "RO-PAT": [("Patna", "Bihar", 25.5941, 85.1376), ("Gaya", "Bihar", 24.7914, 85.0002), ("Muzaffarpur", "Bihar", 26.1209, 85.3647),
               ("Bhagalpur", "Bihar", 25.2425, 86.9842), ("Darbhanga", "Bihar", 26.1542, 85.8918), ("Hajipur", "Bihar", 25.6858, 85.2146),
               ("Arrah", "Bihar", 25.5560, 84.6603), ("Begusarai", "Bihar", 25.4182, 86.1272), ("Purnia", "Bihar", 25.7771, 87.4753),
               ("Biharsharif", "Bihar", 25.1982, 85.5149)],
    "RO-BOM": [("Mumbai", "Maharashtra", 19.1000, 72.9100), ("Thane", "Maharashtra", 19.2183, 72.9781), ("Vashi", "Maharashtra", 19.0850, 73.0200),
               ("Kalyan", "Maharashtra", 19.2437, 73.1355), ("Panvel", "Maharashtra", 18.9894, 73.1175), ("Bhiwandi", "Maharashtra", 19.2813, 73.0483),
               ("Vasai", "Maharashtra", 19.3919, 72.8697), ("Nashik", "Maharashtra", 19.9975, 73.7898), ("Badlapur", "Maharashtra", 19.1550, 73.2650),
               ("Palghar", "Maharashtra", 19.6967, 72.8650), ("Pen", "Maharashtra", 18.7370, 73.0960)],
    "RO-PNQ": [("Pune", "Maharashtra", 18.5204, 73.8567), ("Pimpri-Chinchwad", "Maharashtra", 18.6298, 73.7997), ("Hadapsar", "Maharashtra", 18.5089, 73.9260),
               ("Chakan", "Maharashtra", 18.7606, 73.8636), ("Satara", "Maharashtra", 17.6805, 74.0183), ("Kolhapur", "Maharashtra", 16.7050, 74.2433),
               ("Baramati", "Maharashtra", 18.1517, 74.5770), ("Ahmednagar", "Maharashtra", 19.0948, 74.7480), ("Solapur", "Maharashtra", 17.6599, 75.9064),
               ("Lonavala", "Maharashtra", 18.7546, 73.4062)],
    "RO-AMD": [("Ahmedabad", "Gujarat", 23.0225, 72.5714), ("Gandhinagar", "Gujarat", 23.2156, 72.6369), ("Vadodara", "Gujarat", 22.3072, 73.1812),
               ("Mehsana", "Gujarat", 23.5880, 72.3693), ("Anand", "Gujarat", 22.5645, 72.9289), ("Nadiad", "Gujarat", 22.6916, 72.8634),
               ("Rajkot", "Gujarat", 22.3039, 70.8022), ("Surat", "Gujarat", 21.1702, 72.8611), ("Himmatnagar", "Gujarat", 23.5980, 72.9660),
               ("Sanand", "Gujarat", 22.9920, 72.3810)],
    "RO-IDR": [("Indore", "Madhya Pradesh", 22.7196, 75.8577), ("Ujjain", "Madhya Pradesh", 23.1765, 75.7885), ("Dewas", "Madhya Pradesh", 22.9676, 76.0534),
               ("Bhopal", "Madhya Pradesh", 23.2599, 77.4126), ("Ratlam", "Madhya Pradesh", 23.3315, 75.0367), ("Pithampur", "Madhya Pradesh", 22.6100, 75.6800),
               ("Khargone", "Madhya Pradesh", 21.8236, 75.6100), ("Mhow", "Madhya Pradesh", 22.5524, 75.7565), ("Dhar", "Madhya Pradesh", 22.6013, 75.3025),
               ("Sehore", "Madhya Pradesh", 23.2032, 77.0844)],
    "RO-NAG": [("Nagpur", "Maharashtra", 21.1458, 79.0882), ("Wardha", "Maharashtra", 20.7453, 78.6022), ("Amravati", "Maharashtra", 20.9374, 77.7796),
               ("Chandrapur", "Maharashtra", 19.9615, 79.2961), ("Bhandara", "Maharashtra", 21.1667, 79.6500), ("Kamptee", "Maharashtra", 21.2333, 79.2000),
               ("Gondia", "Maharashtra", 21.4600, 80.1950), ("Yavatmal", "Maharashtra", 20.3888, 78.1204), ("Akola", "Maharashtra", 20.7002, 77.0082),
               ("Hinganghat", "Maharashtra", 20.5480, 78.8390)],
}
PILOT_OUTLETS = [  # locality, lat, lng, format
    (PILOT_SITE["locality"], PILOT_SITE["lat"], PILOT_SITE["lng"], "ARENA"), ("Hebbal", 13.035, 77.597, "NEXA"), ("Yeshwanthpur", 13.028, 77.54, "ARENA"),
    ("Peenya", 13.03, 77.515, "EXT"), ("Whitefield", 12.969, 77.75, "NEXA"), ("Electronic City", 12.845, 77.66, "ARENA"),
    ("JP Nagar", 12.906, 77.585, "ARENA"), ("Kanakapura Road", 12.878, 77.556, "EXT"), ("Mysore Road", 12.95, 77.5, "ARENA"),
    ("KR Puram", 13.007, 77.696, "NEXA"), ("Yelahanka", 13.1, 77.596, "ARENA"), ("Bommanahalli", 12.9, 77.625, "QUICK"),
    ("Rajajinagar", 12.99, 77.553, "ARENA"), ("Mysuru", 12.3, 76.64, "RURAL"), ("Tumakuru", 13.34, 77.1, "NEXA_RURAL"),
]
# bays of the pilot outlet: id, number, floor, bay type
PILOT_BAYS = [("B-GF-01", "GF-01", "Ground floor", "EXP"), ("B-GF-02", "GF-02", "Ground floor", "TECH"),
              ("B-GF-03", "GF-03", "Ground floor", "TECH"), ("B-GF-04", "GF-04", "Ground floor", "DIAG"),
              ("B-GF-05", "GF-05", "Ground floor", "ALIGN"), ("B-GF-06", "GF-06", "Ground floor", "ALIGN"),
              ("B-FF-01", "FF-01", "First floor", "TECH"), ("B-GF-07", "GF-07", "Ground floor", "WASH"),
              ("B-GF-08", "GF-08", "Ground floor", "PARK")]
PILOT_MACHINE_BAY = {"GF-L01": "B-GF-01", "GF-L02": "B-GF-02", "EQ-12": "B-GF-01", "EQ-07": "B-GF-03", "EQ-05": "B-GF-04",
                     "EQ-01": "B-GF-05", "EQ-02": "B-GF-06", "EQ-06": "B-GF-06", "EQ-08": "B-GF-06", "EQ-09": "B-FF-01"}

SCHEMA = """
CREATE TABLE IF NOT EXISTS master_versions (id INTEGER PRIMARY KEY, published_at REAL, published_by TEXT, notes TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS outlet_formats (code TEXT, version_id INTEGER, name TEXT, note TEXT, active INTEGER DEFAULT 1,
    PRIMARY KEY(code, version_id));
CREATE TABLE IF NOT EXISTS bay_types (code TEXT, version_id INTEGER, name TEXT, PRIMARY KEY(code, version_id));
CREATE TABLE IF NOT EXISTS machine_types (type_code TEXT, version_id INTEGER, category TEXT, name TEXT, variants TEXT,
    default_importance TEXT, calibration_required INTEGER, iot_kit_available INTEGER, icon TEXT, typical_amc_price REAL,
    retired INTEGER DEFAULT 0, per_bay REAL, per_load REAL, PRIMARY KEY(type_code, version_id));
CREATE TABLE IF NOT EXISTS task_templates (id TEXT, version_id INTEGER, type_code TEXT, task_name TEXT, task_type TEXT,
    frequency TEXT, reminder_days INTEGER, default_done_by TEXT, mandatory_evidence TEXT, PRIMARY KEY(id, version_id));
CREATE TABLE IF NOT EXISTS applicability (type_code TEXT, format_code TEXT, version_id INTEGER, rule TEXT, min_qty INTEGER,
    PRIMARY KEY(type_code, format_code, version_id));
CREATE TABLE IF NOT EXISTS dealers (code TEXT PRIMARY KEY, name TEXT, region TEXT, ro TEXT, city TEXT);
CREATE TABLE IF NOT EXISTS regional_offices (code TEXT PRIMARY KEY, name TEXT, state TEXT, region TEXT, lat REAL, lng REAL);
CREATE TABLE IF NOT EXISTS outlets (code TEXT, version_id INTEGER, name TEXT, format_code TEXT, dealer TEXT, ro TEXT, city TEXT,
    state TEXT, lat REAL, lng REAL, PRIMARY KEY(code, version_id));
CREATE TABLE IF NOT EXISTS outlet_stats (code TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS outlet_machines (outlet TEXT, type_code TEXT, qty INTEGER, PRIMARY KEY(outlet, type_code));
CREATE TABLE IF NOT EXISTS bays (id TEXT PRIMARY KEY, outlet TEXT, number TEXT, floor TEXT, bay_type TEXT, source TEXT DEFAULT 'seed');
CREATE TABLE IF NOT EXISTS type_requests (id TEXT PRIMARY KEY, outlet TEXT, name TEXT, category TEXT, reason TEXT, requested_by TEXT,
    requested_by_name TEXT, requested_at REAL, state TEXT, decided_by TEXT, decided_at REAL, note TEXT);
CREATE TABLE IF NOT EXISTS master_uploads (id TEXT PRIMARY KEY, uploaded_at REAL, uploaded_by TEXT, data TEXT, errors TEXT, diff TEXT,
    state TEXT);
"""


def _rule(r):
    r = (r or "").strip()
    m = re.fullmatch(r"(?i)mandatory\s*:\s*(\d+)", r)
    if m:
        return "Mandatory", int(m.group(1))
    if r.lower() == "optional":
        return "Optional", 0
    if r.upper() in ("N/A", "NA", ""):
        return "N/A", 0
    raise ValueError(r)


def demo_network(r):
    """Anonymised dealer groups around every RO, each outlet at a real town of the RO's area. `r` is the seed's random generator:
    it is drawn exactly as before the towns were introduced, so formats and demo figures stay the same. Each outlet also carries
    the point the older seed placed it at (`old`), so carried-over master versions can be moved to the town (fix_outlet_locations)."""
    fmt_pool = ["ARENA"] * 8 + ["NEXA"] * 5 + ["EXT"] * 2 + ["RURAL"] * 2 + ["NEXA_RURAL", "MASS", "SOW", "QUICK", "BOW"]
    dealers, outlets = [], []
    dn = 1
    for code, name, state, region, rlat, rlng in ROS:
        towns = RO_TOWNS[code]
        nxt = 1                                         # next town of this RO for a non-central outlet
        groups = 2 if code == "RO-BLR" else 2 + r.randint(0, 1)
        for _g in range(groups):
            did = f"D{dn:03d}"
            dname = f"Dealer Group {region[0]}-{dn:02d}"
            dealers.append((did, dname, region, code, name))
            for o in range(2 + r.randint(0, 4)):
                ang = r.random() * math.pi * 2
                dist = 0.04 + r.random() * (0.08 if o == 0 else 0.9)
                fmt = "ARENA" if o == 0 else r.choice(fmt_pool)
                old = (round(rlat + math.sin(ang) * dist, 4), round(rlng + math.cos(ang) * dist * 1.1, 4))
                if o == 0:
                    town, t_state, tlat, tlng = towns[0]
                    oname = f"{dname} – {name} Central"
                else:
                    town, t_state, tlat, tlng = towns[nxt]
                    nxt = nxt + 1 if nxt + 1 < len(towns) else 1
                    oname = f"{dname} – {town}"
                j = random.Random(f"{did}-{o}")         # a few hundred metres apart when two dealers share a town
                lat, lng = round(tlat + (j.random() - 0.5) * 0.03, 4), round(tlng + (j.random() - 0.5) * 0.03, 4)
                outlets.append({"row": (f"{did}-{o + 1}", oname, fmt, did, code, town if o else name, t_state, lat, lng), "old": old})
            dn += 1
    return dealers, outlets


def fix_outlet_locations(db: Database):
    """Master versions published before the towns were introduced (carried across re-seeds) still hold the old random points,
    some of them in the sea or in a neighbouring state. Move every outlet row that still has its old seeded point to its town."""
    _d, outs = demo_network(random.Random(20261217))
    for o in outs:
        code, oname, _f, _dl, _ro, city, state, lat, lng = o["row"]
        db.x("UPDATE outlets SET name=?, city=?, state=?, lat=?, lng=? WHERE code=? AND ABS(lat-?)<1e-6 AND ABS(lng-?)<1e-6",
             (oname, city, state, lat, lng, code, o["old"][0], o["old"][1]))


def seed_masters(db: Database, now):
    r = random.Random(20261217)
    db.x("INSERT OR IGNORE INTO master_versions(id, published_at, published_by, notes, source) VALUES(1, ?, 'Seed', "
         "'Starter lists. MSIL NDNC to replace with the real lists.', 'seed')", (now - 30 * DAY,))
    db.many("INSERT OR IGNORE INTO outlet_formats(code, version_id, name, note) VALUES(?,1,?,?)", FORMATS)
    db.many("INSERT OR IGNORE INTO bay_types(code, version_id, name) VALUES(?,1,?)", BAY_TYPES)
    db.many("INSERT OR IGNORE INTO machine_types(type_code, version_id, category, name, variants, default_importance, calibration_required, "
            "iot_kit_available, icon, typical_amc_price) VALUES(?,1,?,?,?,?,?,?,?,?)",
            [(t[0], t[1], t[2], t[3], t[4], int(t[5]), int(t[6]), t[7], t[8]) for t in TYPES])
    db.many("INSERT OR IGNORE INTO task_templates(id, version_id, type_code, task_name, task_type, frequency, reminder_days, default_done_by, "
            "mandatory_evidence) VALUES(?,1,?,?,?,?,?,?,?)", [(f"TT-{i + 1:03d}", *t) for i, t in enumerate(TASKS)])
    rows = []
    for fmt, _n, _note in FORMATS:
        for t in TYPES:
            rule, q = _rule(APPLY.get(fmt, {}).get(t[0], "N/A"))
            rows.append((t[0], fmt, rule, q))
    db.many("INSERT OR IGNORE INTO applicability(type_code, format_code, version_id, rule, min_qty) VALUES(?,?,1,?,?)", rows)
    db.many("INSERT OR IGNORE INTO regional_offices(code, name, state, region, lat, lng) VALUES(?,?,?,?,?,?)", ROS)

    # demo dealer network: the pilot dealer group plus anonymised groups around every RO
    dealers, outlets = [], []
    dealers.append((PILOT_DEALER, PILOT_SITE["dealer"], "South", "RO-BLR", "Bengaluru"))
    for i, (loc, lat, lng, fmt) in enumerate(PILOT_OUTLETS):
        city = loc if loc in ("Mysuru", "Tumakuru") else "Bengaluru"
        outlets.append((f"{PILOT_DEALER}-{i + 1:02d}", f"{PILOT_SITE['dealer']} – {loc}", fmt, PILOT_DEALER, "RO-BLR", city, "Karnataka", lat, lng))
    d_rows, o_rows = demo_network(r)
    dealers += d_rows
    outlets += [o["row"] for o in o_rows]
    db.many("INSERT OR IGNORE INTO dealers(code, name, region, ro, city) VALUES(?,?,?,?,?)", dealers)
    db.many("INSERT OR IGNORE INTO outlets(code, version_id, name, format_code, dealer, ro, city, state, lat, lng) VALUES(?,1,?,?,?,?,?,?,?,?)",
            outlets)

    # demo stats and machine counts per outlet (the pilot outlet's come from its real register at run time)
    region_of = {ro[0]: ro[3] for ro in ROS}
    stats, mach = [], []
    for code, _name, fmt, dealer, ro, *_ in outlets:
        if code == PILOT_OUTLET:
            continue
        # the story: East is behind (~78%), Central a little; MASS and rural formats lag and miss wheel aligners
        bias = {"South": 2, "East": -26, "Central": -8}.get(region_of[ro], 0) + (2 if dealer == PILOT_DEALER else 0)
        bias += -22 if fmt in ("MASS", "RURAL") else -8 if fmt == "NEXA_RURAL" else 0
        ontime = round(min(99, max(62, 92 + bias / 2 + (r.random() - 0.5) * 8)))
        counts = {}
        for t in TYPES:
            rule, q = _rule(APPLY.get(fmt, {}).get(t[0], "N/A"))
            if rule == "Mandatory":
                n = q + (r.randint(0, 2) if t[0] == "LIFT-2P" else 0)
                if t[0] == "ALIGN" and fmt in ("MASS", "RURAL") and r.random() < 0.75:
                    n = 0                        # MASS and rural outlets mostly have no wheel aligner yet
                elif r.random() < 0.004:
                    n = max(0, q - 1)            # a few other outlets are short of a mandatory machine
                counts[t[0]] = n
            elif rule == "Optional" and r.random() < 0.5:
                counts[t[0]] = 1 + r.randint(0, 1)
        units = sum(counts.values()) + (r.randint(4, 14) if fmt in ("ARENA", "NEXA") else 0)    # plus wrenches, dispensers ...
        down = 1 if r.random() < 0.14 else 0
        late = max(0, round((100 - ontime) / 8 + (r.random() - 0.5) * 2))
        avail = round(min(100, 100 - down * 100 / max(units, 1) - (100 - ontime) / 25), 1)
        stats.append((code, json.dumps({
            "on_time_pct": ontime, "availability_pct": avail, "late": late, "not_working": down,
            "not_working_hours": round(r.uniform(3, 40), 1) if down else 0, "machines": units,
            "lifts": counts.get("LIFT-2P", 0) + counts.get("LIFT-4P", 0) + counts.get("LIFT-SC", 0),
            "amc_coverage_pct": round(min(100, 45 + r.random() * 50)), "due_7d": r.randint(0, 5),
            "prev": {"on_time_pct": ontime - r.randint(-3, 6), "availability_pct": round(avail - r.uniform(-1, 2.5), 1),
                     "late": max(0, late + r.randint(-1, 3)), "not_working": max(0, down + r.randint(-1, 1)),
                     "amc_coverage_pct": round(min(100, 40 + r.random() * 50))}})))
        mach += [(code, k, v) for k, v in counts.items()]
    db.many("INSERT OR REPLACE INTO outlet_stats(code, data) VALUES(?,?)", stats)
    db.many("INSERT OR REPLACE INTO outlet_machines(outlet, type_code, qty) VALUES(?,?,?)", mach)
    db.many("INSERT OR IGNORE INTO bays(id, outlet, number, floor, bay_type, source) VALUES(?,?,?,?,?, 'seed')",
            [(b[0], PILOT_OUTLET, b[1], b[2], b[3]) for b in PILOT_BAYS])


def evidence_for(template_evidence, done_by_outside, cost, task_type):
    """Mandatory evidence for one job: certificate for calibration / inspection certificates, a bill for paid or
    outside-company work, otherwise a photo and the checklist."""
    if template_evidence == "Certificate" or (task_type == "Calibration" and done_by_outside):
        return "Certificate"
    if done_by_outside or (cost or 0) > 0:
        return "Bill"
    return "Photo+Checklist"


class Masters:
    def __init__(self, db: Database):
        self.db = db

    # ------------------------------------------------------------ current version
    def version(self):
        return self.db.one("SELECT MAX(id) v FROM master_versions")["v"] or 1

    def versions(self):
        return self.db.q("SELECT * FROM master_versions ORDER BY id DESC")

    def formats(self, v=None):
        return self.db.q("SELECT * FROM outlet_formats WHERE version_id=? ORDER BY rowid", (v or self.version(),))

    def bay_types(self, v=None):
        return self.db.q("SELECT * FROM bay_types WHERE version_id=? ORDER BY rowid", (v or self.version(),))

    def types(self, v=None, include_retired=True):
        rows = self.db.q("SELECT * FROM machine_types WHERE version_id=? ORDER BY rowid", (v or self.version(),))
        return [r for r in rows if include_retired or not r["retired"]]

    def type_by_code(self, code):
        return self.db.one("SELECT * FROM machine_types WHERE version_id=? AND type_code=?", (self.version(), code))

    def tasks(self, v=None, type_code=None):
        sql, p = "SELECT * FROM task_templates WHERE version_id=?", [v or self.version()]
        if type_code:
            sql += " AND type_code=?"
            p.append(type_code)
        rows = self.db.q(sql + " ORDER BY rowid", p)
        for t in rows:
            t["every_days"] = EVERY_DAYS.get(t["frequency"], 30)
        return rows

    def applicability(self, v=None):
        return self.db.q("SELECT * FROM applicability WHERE version_id=? ORDER BY rowid", (v or self.version(),))

    def outlets(self, v=None):
        return self.db.q("SELECT o.*, d.name dealer_name, r.name ro_name, r.region FROM outlets o LEFT JOIN dealers d ON d.code=o.dealer "
                         "LEFT JOIN regional_offices r ON r.code=o.ro WHERE o.version_id=? ORDER BY o.rowid", (v or self.version(),))

    def outlet(self, code):
        return self.db.one("SELECT o.*, d.name dealer_name, r.name ro_name, r.region FROM outlets o LEFT JOIN dealers d ON d.code=o.dealer "
                           "LEFT JOIN regional_offices r ON r.code=o.ro WHERE o.version_id=? AND o.code=?", (self.version(), code))

    def dealers(self):
        return self.db.q("SELECT * FROM dealers ORDER BY code")

    def ros(self):
        return self.db.q("SELECT * FROM regional_offices ORDER BY rowid")

    def bays(self, outlet):
        bt = {b["code"]: b["name"] for b in self.bay_types()}
        rows = self.db.q("SELECT * FROM bays WHERE outlet=? ORDER BY number", (outlet,))
        for b in rows:
            b["type_name"] = bt.get(b["bay_type"], b["bay_type"])
            b["label"] = f"Bay {b['number']} · {b['type_name']} · {b['floor']}"
        return rows

    def bay(self, bay_id):
        return next((b for b in self.bays(PILOT_OUTLET) if b["id"] == bay_id), None)

    def add_bay(self, outlet, body):
        num = str(body.get("number") or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9-]{1,10}", num):
            raise ValueError("bay number: letters, digits and - only (max 10)")
        if body.get("bay_type") not in {b["code"] for b in self.bay_types()}:
            raise ValueError("choose a bay type")
        if self.db.one("SELECT id FROM bays WHERE outlet=? AND number=?", (outlet, num)):
            raise ValueError(f"bay {num} already exists")
        bid = f"B-{num}"
        self.db.x("INSERT INTO bays(id, outlet, number, floor, bay_type, source) VALUES(?,?,?,?,?, 'user')",
                  (bid, outlet, num, str(body.get("floor") or "Ground floor")[:40], body["bay_type"]))
        return next(b for b in self.bays(outlet) if b["id"] == bid)

    # ------------------------------------------------------------ what an outlet may register
    def allowed_types(self, outlet_code):
        o = self.outlet(outlet_code)
        if not o:
            raise ValueError("unknown outlet")
        rules = {a["type_code"]: a for a in self.applicability() if a["format_code"] == o["format_code"]}
        out = []
        for t in self.types(include_retired=False):
            a = rules.get(t["type_code"])
            if not a or a["rule"] == "N/A":
                continue
            out.append({**t, "rule": a["rule"], "min_qty": a["min_qty"], "tasks": self.tasks(type_code=t["type_code"])})
        fmt = next((f for f in self.formats() if f["code"] == o["format_code"]), None)
        return {"outlet": o, "format": fmt, "types": out}

    # ------------------------------------------------------------ requests for a type that is not in the master (REQ006)
    def request_type(self, user, body, now=None):
        now = now or time.time()
        name = str(body.get("name") or "").strip()
        if not name or len(name) > 80:
            raise ValueError("Equipment name is required")
        rid = "TR-" + str(int(now * 1000))[-7:]
        self.db.x("INSERT INTO type_requests(id, outlet, name, category, reason, requested_by, requested_by_name, requested_at, state) "
                  "VALUES(?,?,?,?,?,?,?,?, 'pending')",
                  (rid, user.get("scope_ref") or PILOT_OUTLET, name, str(body.get("category") or "")[:60], str(body.get("reason") or "")[:300],
                   user["id"], user["name"], now))
        return self.db.one("SELECT * FROM type_requests WHERE id=?", (rid,))

    def requests(self, outlet=None):
        if outlet:
            return self.db.q("SELECT * FROM type_requests WHERE outlet=? ORDER BY requested_at DESC", (outlet,))
        return self.db.q("SELECT * FROM type_requests ORDER BY requested_at DESC")

    def decide_request(self, user, rid, approve, note, now=None):
        now = now or time.time()
        r = self.db.one("SELECT * FROM type_requests WHERE id=?", (rid,))
        if not r or r["state"] != "pending":
            raise ValueError("request not found or already decided")
        self.db.x("UPDATE type_requests SET state=?, decided_by=?, decided_at=?, note=? WHERE id=?",
                  ("approved" if approve else "rejected", user["name"], now, str(note or "")[:300], rid))
        if approve:      # add the type to a new master version, allowed as Optional for every format except Pick-up and drop
            code = "REQ-" + re.sub(r"[^A-Z0-9]+", "-", r["name"].upper()).strip("-")[:16]
            sheets = self.export_dict()
            sheets["machine_types"].append({"type_code": code, "category": r["category"] or "Workshop machinery", "equipment_type": r["name"],
                                            "variants": "", "default_criticality": "Normal", "calibration_required": "No",
                                            "iot_kit_available": "No"})
            row = {"type_code": code}
            for f in self.formats():
                row[f["code"]] = "N/A" if f["code"] == "PND" else "Optional"
            sheets["applicability"].append(row)
            parsed, errors = self.validate(sheets)
            if errors:
                raise ValueError("; ".join(e["message"] for e in errors[:3]))
            self.publish_parsed(parsed, user, f"Added requested type {r['name']} ({rid})", now)
        return self.db.one("SELECT * FROM type_requests WHERE id=?", (rid,))

    # ------------------------------------------------------------ template (download) and upload (validate -> preview -> publish)
    SHEETS = {
        "machine_types": ["type_code", "category", "equipment_type", "variants", "default_criticality", "calibration_required",
                          "iot_kit_available", "per_bay", "per_load"],
        "maintenance_tasks": ["type_code", "task_name", "task_type", "frequency", "reminder_days", "default_done_by", "mandatory_evidence"],
        "outlets": ["outlet_code", "name", "format", "parent_dealer", "ro", "city", "state", "latitude", "longitude"],
        "bay_types": ["bay_type_code", "name"],
    }

    def export_dict(self):
        fmts = [f["code"] for f in self.formats()]
        app = {}
        for a in self.applicability():
            app.setdefault(a["type_code"], {})[a["format_code"]] = f"Mandatory:{a['min_qty']}" if a["rule"] == "Mandatory" else a["rule"]
        return {
            "machine_types": [{"type_code": t["type_code"], "category": t["category"], "equipment_type": t["name"], "variants": t["variants"],
                               "default_criticality": t["default_importance"], "calibration_required": "Yes" if t["calibration_required"] else "No",
                               "iot_kit_available": "Yes" if t["iot_kit_available"] else "No",
                               "per_bay": t["per_bay"], "per_load": t["per_load"]} for t in self.types(include_retired=False)],
            "maintenance_tasks": [{k: t[k] for k in ("type_code", "task_name", "task_type", "frequency", "reminder_days", "default_done_by",
                                                     "mandatory_evidence")} for t in self.tasks()],
            "applicability": [{"type_code": tc, **{f: rules.get(f, "N/A") for f in fmts}} for tc, rules in app.items()
                              if any(t["type_code"] == tc and not t["retired"] for t in self.types())],
            "outlets": [{"outlet_code": o["code"], "name": o["name"], "format": o["format_code"], "parent_dealer": o["dealer"], "ro": o["ro"],
                         "city": o["city"], "state": o["state"], "latitude": o["lat"], "longitude": o["lng"]} for o in self.outlets()],
            "bay_types": [{"bay_type_code": b["code"], "name": b["name"]} for b in self.bay_types()],
        }

    def template_xlsx(self, blank=False):
        d = self.export_dict()
        fmts = [f["code"] for f in self.formats()]
        heads = {**self.SHEETS, "applicability": ["type_code", *fmts]}
        order = ["machine_types", "maintenance_tasks", "applicability", "outlets", "bay_types"]
        sheets = [("instructions", [
            ["How to fill this workbook (Equipment master, demo template)"],
            ["1. One row per item. Keep the header row exactly as it is."],
            ["2. machine_types: type_code must be unique (letters, digits, -). default_criticality: Normal or Very important. "
             "calibration_required / iot_kit_available: Yes or No."],
            ["per_bay and per_load are optional equipment quantities. Use non-negative numbers or leave blank if unknown."],
            ["3. maintenance_tasks: type_code must exist in machine_types. task_type: Preventive, Inspection, Calibration or Part replacement. "
             "frequency: Daily, Weekly, Monthly, Quarterly, Half-yearly or Yearly. default_done_by: In-house or Outside company. "
             "mandatory_evidence: Bill, Certificate or Photo+Checklist."],
            [f"4. applicability: one column per outlet format ({', '.join(fmts)}). Write Mandatory:<minimum quantity>, Optional or N/A."],
            ["5. outlets: format must be one of the format codes above; parent_dealer and ro must be known codes."],
            ["6. Upload the file under Equipment lists -> Upload. You will see row-level errors and a preview before anything is published."],
            ["7. A type left out of machine_types is retired: it can no longer be added, but existing equipment retains its history."],
            ["Note: MSIL NDNC's 'List of Equipment.xlsx' can be mapped to these columns once its headers are shared."],
        ], [140])]
        for name in order:
            rows = [heads[name]]
            if not blank:
                rows += [[rec.get(h, "") for h in heads[name]] for rec in d[name]]
            sheets.append((name, rows, None))
        return write_xlsx(sheets)

    def parse_upload(self, data):
        wb = read_xlsx(data)
        out, errors = {}, []
        for name in ("machine_types", "maintenance_tasks", "applicability", "outlets", "bay_types"):
            rows = wb.get(name)
            if rows is None:
                if name in ("outlets", "bay_types"):
                    continue          # optional sheets: the current list stays
                errors.append({"sheet": name, "row": None, "message": f"Sheet '{name}' is missing"})
                continue
            if not rows:
                errors.append({"sheet": name, "row": 1, "message": "Header row is missing"})
                continue
            head = [h.strip() for h in rows[0]]
            want = self.SHEETS.get(name)
            # Accept the original seven-column template. Missing quantity columns preserve existing values.
            if name == "machine_types" and head == want[:-2]:
                want = head
            if want and head[: len(want)] != want:
                errors.append({"sheet": name, "row": 1, "message": f"Header must be: {', '.join(want)}"})
                continue
            if name == "applicability" and (not head or head[0] != "type_code"):
                errors.append({"sheet": name, "row": 1, "message": "First column must be type_code"})
                continue
            out[name] = [{h: (r[i] if i < len(r) else "") for i, h in enumerate(head) if h} for r in rows[1:] if any(c.strip() for c in r)]
            for i, rec in enumerate(out[name]):
                rec["_row"] = i + 2
        return out, errors

    def validate(self, sheets):
        """Check an uploaded (or edited) master. Returns (parsed, row-level errors)."""
        errors = []

        def err(sheet, row, msg):
            errors.append({"sheet": sheet, "row": row, "message": msg})

        fmts = {f["code"] for f in self.formats()}
        types, tasks, app, outlets, bays = [], [], [], None, None
        seen = set()
        for rec in sheets.get("machine_types", []):
            row = rec.get("_row")
            code = str(rec.get("type_code", "")).strip().upper()
            if not re.fullmatch(r"[A-Z0-9][A-Z0-9-]{0,23}", code):
                err("machine_types", row, f"type_code '{rec.get('type_code', '')}' must be letters, digits and - (max 24)")
                continue
            if code in seen:
                err("machine_types", row, f"type_code {code} is repeated")
                continue
            seen.add(code)
            name = str(rec.get("equipment_type", "")).strip()
            if not name:
                err("machine_types", row, "equipment_type is empty")
            imp = str(rec.get("default_criticality", "")).strip() or "Normal"
            imp = {"high": "Very important", "critical": "Very important", "medium": "Normal", "low": "Normal"}.get(imp.lower(), imp)
            if imp not in IMPORTANCE:
                err("machine_types", row, f"default_criticality must be Normal or Very important (got '{imp}')")
            yn = {}
            for k in ("calibration_required", "iot_kit_available"):
                v = str(rec.get(k, "")).strip().lower() or "no"
                if v not in ("yes", "no"):
                    err("machine_types", row, f"{k} must be Yes or No")
                yn[k] = v == "yes"
            known = self.type_by_code(code)
            quantities = {}
            for field in ("per_bay", "per_load"):
                raw = rec.get(field, (known or {}).get(field))
                try:
                    value = None if raw is None or not str(raw).strip() else float(raw)
                    if value is not None and (not math.isfinite(value) or value < 0):
                        raise ValueError
                    quantities[field] = value
                except (TypeError, ValueError, OverflowError):
                    err("machine_types", row, f"{field} must be a non-negative number or blank")
            types.append({**quantities, "type_code": code, "category": str(rec.get("category", "")).strip() or "Workshop machinery", "name": name,
                          "variants": str(rec.get("variants", "")).strip(), "default_importance": imp, **yn,
                          "icon": (known or {}).get("icon") or "", "typical_amc_price": (known or {}).get("typical_amc_price") or 20000})
        for rec in sheets.get("maintenance_tasks", []):
            row = rec.get("_row")
            code = str(rec.get("type_code", "")).strip().upper()
            if code not in seen:
                err("maintenance_tasks", row, f"type_code {code or '(empty)'} is not in machine_types")
            name = str(rec.get("task_name", "")).strip()
            if not name:
                err("maintenance_tasks", row, "task_name is empty")
            tt = str(rec.get("task_type", "")).strip().capitalize()
            if tt not in TASK_TYPES:
                err("maintenance_tasks", row, "task_type must be Preventive, Inspection, Calibration or Part replacement")
            fq = str(rec.get("frequency", "")).strip().capitalize().replace("Half-Yearly", "Half-yearly")
            if fq not in EVERY_DAYS:
                err("maintenance_tasks", row, "frequency must be Daily, Weekly, Monthly, Quarterly, Half-yearly or Yearly")
            try:
                rd = int(float(str(rec.get("reminder_days", "0")).strip() or 0))
                if not 0 <= rd <= 365:
                    raise ValueError
            except ValueError:
                err("maintenance_tasks", row, "reminder_days must be a whole number from 0 to 365")
                rd = 0
            db_ = str(rec.get("default_done_by", "")).strip().capitalize().replace("Outside Company", "Outside company")
            db_ = "Outside company" if db_.lower() in ("vendor", "outside company") else db_
            if db_ not in DONE_BY:
                err("maintenance_tasks", row, "default_done_by must be In-house or Outside company")
            ev = str(rec.get("mandatory_evidence", "")).strip().replace(" ", "").replace("Photo+checklist", "Photo+Checklist")
            ev = "Certificate" if ev.lower().startswith("certificate") else ev
            if ev not in EVIDENCE:
                err("maintenance_tasks", row, "mandatory_evidence must be Bill, Certificate or Photo+Checklist")
            tasks.append({"type_code": code, "task_name": name, "task_type": tt, "frequency": fq, "reminder_days": rd,
                          "default_done_by": db_, "mandatory_evidence": ev})
        for rec in sheets.get("applicability", []):
            row = rec.get("_row")
            code = str(rec.get("type_code", "")).strip().upper()
            if code not in seen:
                err("applicability", row, f"type_code {code or '(empty)'} is not in machine_types")
                continue
            for k, v in rec.items():
                if k in ("type_code", "_row"):
                    continue
                if k not in fmts:
                    err("applicability", row, f"column {k} is not a known outlet format")
                    continue
                try:
                    rule, q = _rule(str(v))
                except ValueError:
                    err("applicability", row, f"{k}: '{v}' must be Mandatory:<qty>, Optional or N/A")
                    continue
                app.append({"type_code": code, "format_code": k, "rule": rule, "min_qty": q})
        if "outlets" in sheets:
            outlets, seen_o = [], set()
            dealers = {d["code"] for d in self.dealers()}
            ros = {r["code"] for r in self.ros()}
            for rec in sheets["outlets"]:
                row = rec.get("_row")
                code = str(rec.get("outlet_code", "")).strip()
                if not code or code in seen_o:
                    err("outlets", row, f"outlet_code '{code}' is empty or repeated")
                    continue
                seen_o.add(code)
                if rec.get("format", "").strip() not in fmts:
                    err("outlets", row, f"format '{rec.get('format', '')}' is not a known outlet format")
                if rec.get("parent_dealer", "").strip() not in dealers:
                    err("outlets", row, f"parent_dealer '{rec.get('parent_dealer', '')}' is not a known dealer code")
                if rec.get("ro", "").strip() not in ros:
                    err("outlets", row, f"ro '{rec.get('ro', '')}' is not a known regional office")
                try:
                    lat, lng = float(rec.get("latitude")), float(rec.get("longitude"))
                    if not (6 <= lat <= 38 and 68 <= lng <= 98):
                        raise ValueError
                except (TypeError, ValueError):
                    err("outlets", row, "latitude / longitude must be numbers inside India")
                    lat = lng = 0
                outlets.append({"code": code, "name": rec.get("name", "").strip(), "format_code": rec.get("format", "").strip(),
                                "dealer": rec.get("parent_dealer", "").strip(), "ro": rec.get("ro", "").strip(),
                                "city": rec.get("city", "").strip(), "state": rec.get("state", "").strip(), "lat": lat, "lng": lng})
            if PILOT_OUTLET not in seen_o:
                err("outlets", None, f"the pilot outlet {PILOT_OUTLET} cannot be removed (it has live records)")
        if "bay_types" in sheets:
            bays, seen_b = [], set()
            for rec in sheets["bay_types"]:
                code = str(rec.get("bay_type_code", "")).strip().upper()
                if not code or code in seen_b or not rec.get("name", "").strip():
                    err("bay_types", rec.get("_row"), "bay_type_code and name are required and must be unique")
                    continue
                seen_b.add(code)
                bays.append({"code": code, "name": rec["name"].strip()})
        if not types:
            err("machine_types", None, "No equipment types found")
        return {"types": types, "tasks": tasks, "applicability": app, "outlets": outlets, "bay_types": bays}, errors

    def diff(self, parsed):
        cur = {t["type_code"]: t for t in self.types(include_retired=False)}
        new = {t["type_code"]: t for t in parsed["types"]}
        added = [c for c in new if c not in cur]
        retired = [c for c in cur if c not in new]
        changed = []
        for c in new:
            if c in cur:
                o, n = cur[c], new[c]
                fields = [f for f, nf in (("category", "category"), ("name", "name"), ("variants", "variants"),
                                          ("default_importance", "default_importance")) if (o[f] or "") != (n[nf] or "")]
                fields.extend(k for k in ("per_bay", "per_load") if o.get(k) != n.get(k))
                if bool(o["calibration_required"]) != n["calibration_required"]:
                    fields.append("calibration_required")
                if bool(o["iot_kit_available"]) != n["iot_kit_available"]:
                    fields.append("iot_kit_available")
                if fields:
                    changed.append({"type_code": c, "fields": fields})
        ct = {(t["type_code"], t["task_name"]): t for t in self.tasks()}
        nt = {(t["type_code"], t["task_name"]): t for t in parsed["tasks"]}
        task_changes = {"added": [f"{k[0]}: {k[1]}" for k in nt if k not in ct], "removed": [f"{k[0]}: {k[1]}" for k in ct if k not in nt],
                        "changed": [f"{k[0]}: {k[1]}" for k in nt if k in ct and any(
                            str(ct[k][f]) != str(nt[k][f]) for f in ("task_type", "frequency", "reminder_days", "default_done_by",
                                                                      "mandatory_evidence"))]}
        ca = {(a["type_code"], a["format_code"]): (a["rule"], a["min_qty"]) for a in self.applicability()}
        app_changes = [f"{a['type_code']} / {a['format_code']}: {ca.get((a['type_code'], a['format_code']), ('N/A', 0))[0]} -> {a['rule']}"
                       + (f":{a['min_qty']}" if a["rule"] == "Mandatory" else "")
                       for a in parsed["applicability"] if ca.get((a["type_code"], a["format_code"]), ("N/A", 0)) != (a["rule"], a["min_qty"])]
        out = {"types": {"added": added, "changed": changed, "retired": retired}, "tasks": task_changes, "applicability": app_changes}
        if parsed.get("outlets") is not None:
            co = {o["code"]: o for o in self.outlets()}
            no = {o["code"]: o for o in parsed["outlets"]}
            out["outlets"] = {"added": [c for c in no if c not in co], "removed": [c for c in co if c not in no],
                              "changed": [c for c in no if c in co and any(str(no[c][f]) != str(co[c][f]) for f in ("name", "format_code", "dealer",
                                                                                                                   "ro", "city", "state"))]}
        return out

    def stage_upload(self, user, data, now=None):
        now = now or time.time()
        sheets, errors = self.parse_upload(data)
        parsed, verrs = ({}, []) if errors else self.validate(sheets)
        errors += verrs
        uid = "MU-" + str(int(now * 1000))[-8:]
        d = self.diff(parsed) if not errors else None
        self.db.x("INSERT INTO master_uploads(id, uploaded_at, uploaded_by, data, errors, diff, state) VALUES(?,?,?,?,?,?,?)",
                  (uid, now, user["name"], json.dumps(parsed), json.dumps(errors), json.dumps(d), "invalid" if errors else "ready"))
        return {"id": uid, "errors": errors, "diff": d, "state": "invalid" if errors else "ready",
                "counts": {k: len(v) for k, v in parsed.items() if isinstance(v, list)} if parsed else {}}

    def publish_upload(self, user, upload_id, notes, now=None):
        u = self.db.one("SELECT * FROM master_uploads WHERE id=?", (upload_id,))
        if not u or u["state"] != "ready":
            raise ValueError("this upload has errors or was already published; upload the file again")
        v = self.publish_parsed(json.loads(u["data"]), user, notes or "Uploaded master", now)
        self.db.x("UPDATE master_uploads SET state='published' WHERE id=?", (upload_id,))
        return v

    def publish_parsed(self, parsed, user, notes, now=None):
        now = now or time.time()
        old = self.version()
        v = old + 1
        self.db.x("INSERT INTO master_versions(id, published_at, published_by, notes, source) VALUES(?,?,?,?, 'user')",
                  (v, now, user["name"], str(notes)[:300]))
        new_codes = {t["type_code"] for t in parsed["types"]}
        for t in parsed["types"]:
            self.db.x("INSERT INTO machine_types(type_code, version_id, category, name, variants, default_importance, calibration_required, "
                      "iot_kit_available, icon, typical_amc_price, per_bay, per_load, retired) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)",
                      (t["type_code"], v, t["category"], t["name"], t["variants"], t["default_importance"], int(t["calibration_required"]),
                       int(t["iot_kit_available"]), t["icon"], t["typical_amc_price"], t.get("per_bay"), t.get("per_load")))
        for t in self.types(old):      # types left out are retired: kept for the history of existing machines
            if t["type_code"] not in new_codes:
                self.db.x("INSERT INTO machine_types(type_code, version_id, category, name, variants, default_importance, calibration_required, "
                          "iot_kit_available, icon, typical_amc_price, per_bay, per_load, retired) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)",
                          (t["type_code"], v, t["category"], t["name"], t["variants"], t["default_importance"], t["calibration_required"],
                           t["iot_kit_available"], t["icon"], t["typical_amc_price"], t.get("per_bay"), t.get("per_load")))
        for i, t in enumerate(parsed["tasks"]):
            self.db.x("INSERT INTO task_templates(id, version_id, type_code, task_name, task_type, frequency, reminder_days, default_done_by, "
                      "mandatory_evidence) VALUES(?,?,?,?,?,?,?,?,?)",
                      (f"TT-{i + 1:03d}", v, t["type_code"], t["task_name"], t["task_type"], t["frequency"], t["reminder_days"],
                       t["default_done_by"], t["mandatory_evidence"]))
        given = {(a["type_code"], a["format_code"]): a for a in parsed["applicability"]}
        for t in parsed["types"]:
            for f in self.formats(old):
                a = given.get((t["type_code"], f["code"]), {"rule": "N/A", "min_qty": 0})
                self.db.x("INSERT INTO applicability(type_code, format_code, version_id, rule, min_qty) VALUES(?,?,?,?,?)",
                          (t["type_code"], f["code"], v, a["rule"], a["min_qty"]))
        for f in self.formats(old):
            self.db.x("INSERT INTO outlet_formats(code, version_id, name, note, active) VALUES(?,?,?,?,?)",
                      (f["code"], v, f["name"], f["note"], f["active"]))
        bts = parsed.get("bay_types") or [{"code": b["code"], "name": b["name"]} for b in self.bay_types(old)]
        # Older workbooks predate the two additional bay types.
        bts = [*bts, *(b for b in self.bay_types(old) if b["code"] in ("ELEC", "TWO_TECH")
                       and not any(row["code"] == b["code"] for row in bts))]
        self.db.many("INSERT INTO bay_types(code, version_id, name) VALUES(?,?,?)", [(b["code"], v, b["name"]) for b in bts])
        ols = parsed.get("outlets")
        if ols is None:
            ols = [{k: o[k] for k in ("code", "name", "format_code", "dealer", "ro", "city", "state", "lat", "lng")} for o in self.outlets(old)]
        self.db.many("INSERT INTO outlets(code, version_id, name, format_code, dealer, ro, city, state, lat, lng) VALUES(?,?,?,?,?,?,?,?,?,?)",
                     [(o["code"], v, o["name"], o["format_code"], o["dealer"], o["ro"], o["city"], o["state"], o["lat"], o["lng"]) for o in ols])
        return self.db.one("SELECT * FROM master_versions WHERE id=?", (v,))

    def save_format(self, user, body, now=None):
        """Add or rename an outlet format (the list is data, not code). Creates a new master version."""
        code = str(body.get("code") or "").strip().upper()
        name = str(body.get("name") or "").strip()
        if not re.fullmatch(r"[A-Z][A-Z0-9_]{1,15}", code) or not name:
            raise ValueError("format code (A-Z, 0-9, _) and name are required")
        sheets = self.export_dict()
        for rec in sheets.values():
            for i, r in enumerate(rec):
                r["_row"] = i + 2
        parsed, errors = self.validate(sheets)
        if errors:
            raise ValueError(errors[0]["message"])
        exists = any(f["code"] == code for f in self.formats())
        v = self.publish_parsed(parsed, user, f"{'Renamed' if exists else 'Added'} outlet format {code}: {name}", now)
        if exists:
            self.db.x("UPDATE outlet_formats SET name=?, note=? WHERE code=? AND version_id=?", (name, str(body.get("note") or "")[:120], code, v["id"]))
        else:
            self.db.x("INSERT INTO outlet_formats(code, version_id, name, note) VALUES(?,?,?,?)", (code, v["id"], name, str(body.get("note") or "")[:120]))
            self.db.many("INSERT INTO applicability(type_code, format_code, version_id, rule, min_qty) VALUES(?,?,?, 'N/A', 0)",
                         [(t["type_code"], code, v["id"]) for t in self.types(v["id"])])
        return v

    # ------------------------------------------------------------ network views (scope-filtered by the caller)
    def outlet_counts(self, code, pilot_counts=None):
        if code == PILOT_OUTLET and pilot_counts is not None:
            return pilot_counts
        return {r["type_code"]: r["qty"] for r in self.db.q("SELECT * FROM outlet_machines WHERE outlet=?", (code,))}

    def missing_mandatory(self, outlets, pilot_counts=None):
        rules = {}
        for a in self.applicability():
            if a["rule"] == "Mandatory":
                rules.setdefault(a["format_code"], []).append(a)
        names = {t["type_code"]: t["name"] for t in self.types()}
        out = []
        for o in outlets:
            have = self.outlet_counts(o["code"], pilot_counts)
            miss = [{"type_code": a["type_code"], "name": names.get(a["type_code"], a["type_code"]), "need": a["min_qty"],
                     "have": have.get(a["type_code"], 0)} for a in rules.get(o["format_code"], []) if have.get(a["type_code"], 0) < a["min_qty"]]
            if miss:
                out.append({"outlet": o["code"], "name": o["name"], "format": o["format_code"], "dealer": o["dealer"], "ro": o["ro"],
                            "missing": miss})
        return out

    def stats(self, code):
        r = self.db.one("SELECT data FROM outlet_stats WHERE code=?", (code,))
        return json.loads(r["data"]) if r else None
