import json, math, random
rng = random.Random(3)
b, s, g, w, p = [], [], [], [], []
def rect(x0, z0, x1, z1): return [x0, z0, x1, z0, x1, z1, x0, z1]  # ccw in x-z (positive shoelace)? check below
def area(r):
    a = 0
    for i in range(0, len(r), 2):
        x0, z0 = r[i], r[i+1]; x1, z1 = r[(i+2) % len(r)], r[(i+3) % len(r)]
        a += x0*z1 - x1*z0
    return a/2
assert area(rect(0,0,10,10)) > 0
for i in range(-4, 5):
    for j in range(-4, 5):
        cx, cz = i*90, j*80
        if (i, j) == (1, 1):
            g.append([0, rect(cx-35, cz-30, cx+35, cz+30)]); continue
        if (i, j) == (-2, 1):
            w.append([0, 0, rect(cx-40, cz-30, cx+40, cz+30)]); continue
        x0, x1, z0, z1 = cx-35, cx+35, cz-30, cz+30
        x = x0
        while x < x1 - 1:
            ww = min(14 + rng.random()*10, x1 - x)
            b.append([round(17 + rng.random()*5, 1), 0, 0, 1, rect(x, z1-13, x+ww, z1)])
            b.append([round(17 + rng.random()*5, 1), 0, 0, 4, rect(x, z0, x+ww, z0+13)])
            x += ww
for i in range(-4, 6):
    s.append(['Gata %d' % i, 3 if i % 2 else 5, [i*90-45, -400, i*90-45, 400]])
for j in range(-4, 6):
    s.append(['Väg %d' % j, 4, [-400, j*80-40, 400, j*80-40]])
s.append(['', 0, [90-30, 80, 90+30, 80]])
# church with dome, modern tower, building with a courtyard hole
b.append([24, 0, 1, 0, rect(170, -20, 200, 10)])
b.append([30, 0, 1 | 16, 0, rect(178, -12, 192, 2)])
b.append([62, 0, 8, 0, rect(-200, -200, -180, -180)])
b.append([20, 0, 0, 0, rect(250, 150, 300, 200), [[260, 160, 260, 190, 290, 190, 290, 160]]])
house = {'c': [0.0, 26.0], 'n': [0.0, 1.0], 'w': 24, 'd': 13, 'storeys': 6, 'window_storey': 4}
b = [r for r in b if not (len(r) > 4 and -14 < (r[4][0]+r[4][2])/2 < 14 and 10 < (r[4][1]+r[4][5])/2 < 28)]
doc = {'v': 1, 'o': [59.345, 18.048], 'ext': [-1100, -1000, 1100, 1000], 'sw': [2.5, 8, 4.5, 8, 10, 12, 15], 'b': b, 's': s, 'g': g, 'w': w, 'p': [rect(130, -30, 160, 20)],
       'lm': {'Vasaparken': [90, 80], 'Odenplan': [140, 30], 'crane': [-300, -250]}, 'mu': {}, 'house': house}
import sys
json.dump(doc, open(sys.argv[1], 'w'))
print(len(b), 'buildings')
