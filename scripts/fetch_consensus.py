import sys

from curl_cffi import requests


response = requests.get(sys.argv[1], impersonate="chrome", timeout=30)
response.raise_for_status()
sys.stdout.buffer.write(response.content)
