import re


def media_tracks(sdp, audio=False):
    kinds = (b"m=video ", b"m=audio ") if audio else (b"m=video ",)
    sections = re.split(rb"(?m)(?=^m=)", sdp)
    return [match for section in sections if section.startswith(kinds)
            for match in re.findall(rb"(?m)^a=control:(trackID=\d+)\r?$", section)]
