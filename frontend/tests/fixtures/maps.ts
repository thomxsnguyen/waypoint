// A minimal external Google Maps double. DayMap's actual marker creation and
// selection code still runs, including its shared stable activity identifiers.
export const mapsScript = `
class TestMap {
 constructor(element) { this.element=element; element.setAttribute('data-testid','google-map'); }
 setCenter() {} setZoom() {} fitBounds() {} panTo() {}
}
class Bounds { extend() {} getCenter() { return {lat:35,lng:139}; } }
class Marker {
 constructor(options) { this.position=options.position; this.content=options.content; this.map=options.map; }
 set map(value) { if(value) value.element.appendChild(this.content); else this.content?.remove(); }
}
class Polyline {
 constructor({map,icons}) {
   this.element=document.createElement('span');
   this.element.dataset.arrow=icons[0].icon.path;
   map.element.appendChild(this.element);
 }
 setMap(map){if(!map)this.element.remove();}
}
class Route {
 static async computeRoutes({origin,destination,intermediates}) {
   const points=[origin,...intermediates.map(p=>p.location),destination];
   return {routes:[{legs:points.slice(1).map((p,i)=>({
     durationMillis:720000,path:[points[i],p]
   }))}]};
 }
}
window.google={maps:{Polyline,SymbolPath:{FORWARD_CLOSED_ARROW:"forward"},Map:TestMap,LatLngBounds:Bounds,marker:{AdvancedMarkerElement:Marker},importLibrary:async(name)=>name==="routes"?{Route}:{}}};
window.waypointMapsReady();
`;
