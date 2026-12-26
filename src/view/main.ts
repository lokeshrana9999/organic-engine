// Opens the viewer for one asset without an agent: npm run view -- "FOLDER OF THE ASSET" [port]
import { Studio } from '../engine/studio.ts';
import { Project } from '../store/index.ts';
import { Viewer } from './server.ts';

const [folder, port] = process.argv.slice(2);
try {
  const { folder: real } = Project.open(folder), viewer = await new Viewer(new Studio()).start(Number(port) || 0);
  console.log(viewer.address(real));
  setInterval(() => {}, 1e9);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
