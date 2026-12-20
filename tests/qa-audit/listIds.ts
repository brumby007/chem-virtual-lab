import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
const ids = Object.keys(SUBSTANCES_V2);
console.log("TOTAL", ids.length);
console.log(ids.join(", "));
