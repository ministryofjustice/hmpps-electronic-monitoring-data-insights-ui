import Polygon from 'ol/geom/Polygon'
import { fromLonLat, toLonLat } from 'ol/proj'
import { getDistance } from 'ol/sphere'
import { buildExclusionZoneFeatures, countPointsInZones } from './exclusionZoneFeatures'

describe('buildExclusionZoneFeatures', () => {
  it('preserves the supplied polygon boundary after projection', () => {
    const boundary = [
      [-0.1, 51.5],
      [-0.1, 51.51],
      [-0.09, 51.51],
      [-0.1, 51.5],
    ]
    const features = buildExclusionZoneFeatures([
      {
        name: 'Polygon zone',
        address: '1 Test St',
        geometry: { type: 'Polygon', coordinates: [boundary] },
      },
    ])
    expect(features).toHaveLength(1)
    const feature = features[0]
    const geometry = feature.getGeometry()
    expect(geometry).toBeInstanceOf(Polygon)
    if (!(geometry instanceof Polygon)) throw new Error('Expected polygon geometry')
    expect(geometry.getCoordinates()).toEqual([boundary.map(coordinate => fromLonLat(coordinate))])
    expect(feature.get('name')).toBe('Polygon zone')
    expect(feature.get('address')).toBe('1 Test St')
  })

  it.each([100, 250])('renders a circular exclusion at the supplied centre with radius %s metres', radiusMetres => {
    const centre = [-0.1, 51.5]
    const features = buildExclusionZoneFeatures([
      {
        name: 'Circle zone',
        address: '2 Test St',
        geometry: { type: 'Point', coordinates: centre, radiusMetres },
      },
    ])
    expect(features).toHaveLength(1)
    const feature = features[0]
    const geometry = feature.getGeometry()
    expect(geometry).toBeInstanceOf(Polygon)
    if (!(geometry instanceof Polygon)) throw new Error('Expected circular polygon')
    const boundary = geometry.getCoordinates()[0]
    expect(boundary).toHaveLength(65)
    expect(boundary[0]).toEqual(boundary[64])
    boundary.forEach(coordinate => expect(getDistance(centre, toLonLat(coordinate))).toBeCloseTo(radiusMetres, 3))
  })

  it('skips missing geometries and unsupported geometry types', () => {
    expect(
      buildExclusionZoneFeatures([
        { name: 'Missing geometry' },
        { name: 'Unsupported geometry', geometry: { type: 'LineString', coordinates: [] } },
      ]),
    ).toEqual([])
  })

  it.each([0, -1, NaN, Infinity])('skips an invalid point radius of %s', radiusMetres => {
    expect(
      buildExclusionZoneFeatures([
        { name: 'Invalid circle', geometry: { type: 'Point', coordinates: [-0.1, 51.5], radiusMetres } },
      ]),
    ).toEqual([])
  })

  it('handles an empty or absent zone list', () => {
    expect(buildExclusionZoneFeatures([])).toEqual([])
    expect(buildExclusionZoneFeatures(null)).toEqual([])
  })
})

describe('countPointsInZones', () => {
  const zones = buildExclusionZoneFeatures([
    { name: 'A', geometry: { type: 'Point', coordinates: [-0.1, 51.5], radiusMetres: 100 } },
    { name: 'B', geometry: { type: 'Point', coordinates: [-0.1005, 51.5], radiusMetres: 100 } },
  ])

  it('counts each point inside any zone once, ignoring points outside', () => {
    const points = [fromLonLat([-0.1, 51.5]), fromLonLat([-0.1003, 51.5]), fromLonLat([0.5, 52])]

    expect(countPointsInZones(points, zones)).toBe(2)
  })

  it('returns 0 when there are no zones', () => {
    expect(countPointsInZones([fromLonLat([-0.1, 51.5])], [])).toBe(0)
  })
})
