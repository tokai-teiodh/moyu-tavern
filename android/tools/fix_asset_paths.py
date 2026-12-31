import sys, zipfile

def main(src, dst):
    fixed = 0
    with zipfile.ZipFile(src, 'r') as zin, zipfile.ZipFile(dst, 'w') as zout:
        for info in zin.infolist():
            name = info.filename
            new_name = name.replace('\\', '/') if (name.startswith('assets') and '\\' in name) else name
            if new_name != name:
                fixed += 1
            data = zin.read(info.filename)
            zi = zipfile.ZipInfo(new_name, date_time=info.date_time)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zi.internal_attr = info.internal_attr
            zi.create_system = info.create_system
            zout.writestr(zi, data)
    print('asset paths fixed:', fixed)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
