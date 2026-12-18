# India map file

`india_official.geojson` draws the network map (plain SVG, no tiles, no foreign-language labels).

**Source** (downloaded 17 Dec 2026 from https://github.com/datameet/maps, simplified for display):

* India outline: `Country/india-composite.geojson`, licence **CC-0**. Its README describes it as following the official
  boundary of India as per the Survey of India, including the disputed territories (it is compiled from public-domain
  sources: US State Dept LSIB, Pakistan admin boundaries via HDX, Natural Earth for the Shaksgam valley).
* States and UTs (36): `States/Admin2` shapefile, licence **CC BY 4.0** (attribution: DataMeet).

**Checks done when the file was built** (point-in-polygon on the outline and the state shapes):
Gilgit and Aksai Chin fall inside Ladakh, Muzaffarabad inside Jammu & Kashmir, Tawang and Itanagar inside Arunachal
Pradesh; Lahore and Kathmandu fall outside India. Jammu & Kashmir and Ladakh follow the official boundary.

**Before showing it to MSIL:** have someone compare the map with the Survey of India political map
(surveyofindia.gov.in), and ask MSIL whether their brand team has an approved India map file to use instead. To replace
the map, put a GeoJSON file here with the same name: a feature with `"kind": "outline"` for India and features with
`"kind": "state"` and `"name"` for the states (longitude / latitude, WGS84).

Do not replace it with OpenStreetMap, Google, world-atlas or other generic world boundary data.
