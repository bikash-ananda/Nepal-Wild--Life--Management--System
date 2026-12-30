import re


def video_tracks(sdp):
    sections = re.split(rb"(?m)(?=^m=)", sdp)
    return [match for section in sections if section.startswith(b"m=video ")
            for match in re.findall(rb"(?m)^a=control:(trackID=\d+)\r?$", section)]
