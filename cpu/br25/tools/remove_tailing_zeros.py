#!/usr/bin/env python3
"""Strip trailing padding bytes (JieLi remove_tailing_zeros)."""
import argparse
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("-i", required=True)
p.add_argument("-o", required=True)
p.add_argument("-mark", default="ff")
args = p.parse_args()
mark = int(args.mark, 16)
data = Path(args.i).read_bytes()
while data and data[-1] == mark:
    data = data[:-1]
Path(args.o).write_bytes(data)
