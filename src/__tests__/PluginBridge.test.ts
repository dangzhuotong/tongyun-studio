import {beforeEach, describe, expect, it, vi} from 'vitest';
const native = vi.hoisted(() => ({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core', () => ({isTauri:() => true, invoke:native.invoke}));
import {readProjectFileContent, sendHttpRequest, startProjectService, stopProjectService} from '../bridge';

beforeEach(() => native.invoke.mockReset().mockResolvedValue(null));
describe('desktop plugin bridge', () => {
 it('routes operations through the broker with explicit caller and project scope', async () => {
  await readProjectFileContent('alpha','.http/requests.http','api');
  expect(native.invoke).toHaveBeenLastCalledWith('invoke_plugin',{
   pluginId:'api',projectId:'alpha',operation:'read_project_file_content',
   arguments:{id:'alpha',relativePath:'.http/requests.http'},
  });
  await startProjectService('beta','npm run build');
  expect(native.invoke).toHaveBeenLastCalledWith('invoke_plugin',{
   pluginId:'dev',projectId:'beta',operation:'start_project_service',
   arguments:{id:'beta',command:'npm run build'},
  });
 });
 it('rejects unscoped HTTP before sending a native request', async () => {
  await expect(sendHttpRequest('GET','https://example.invalid',[])).rejects.toThrow('选择项目');
  expect(native.invoke).not.toHaveBeenCalled();
 });
 it('preserves the host stop route independently of plugin activation', async () => {
  await stopProjectService('alpha','service-1');
  expect(native.invoke).toHaveBeenCalledWith('stop_project_service',{id:'alpha',serviceId:'service-1'});
 });
});
