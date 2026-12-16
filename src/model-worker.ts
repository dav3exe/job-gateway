/**
 * Run by the desktop app in its own process, with the data folder as the working folder:
 * `check` reports which models are present; `download` fetches the missing ones, reporting progress.
 * Messages go only to the app (process.parentPort). Outside the app it prints them instead.
 */
import { desktopPort, type DesktopMessage } from './lib/desktop-port.js';
import { downloadModels, modelsPresent } from './lib/model-download.js';

const port = desktopPort();
const send = (message: DesktopMessage) => {
  if (port) port.postMessage(message);
  else console.log(JSON.stringify(message));
};
const root = process.cwd();

if (process.argv.includes('download')) {
  try {
    await downloadModels(root, (progress) => {
      send({ type: 'models-progress', ...progress });
    });
    send({ type: 'models', ...modelsPresent(root) });
  } catch (error) {
    send({ type: 'models-failed', message: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  }
} else {
  send({ type: 'models', ...modelsPresent(root) });
}
// The model runtime keeps threads alive after its work; end once the last message has had time to go out.
setTimeout(() => process.exit(), 200);
