import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCameraConstraintsList,
  classifyCameraError,
  shouldRetryNextConstraint,
} from './cameraQrHelper.ts';

test('buildCameraConstraintsList builds preferred device -> ideal rear camera -> generic fallback', () => {
  const defaultChain = buildCameraConstraintsList();
  assert.equal(defaultChain.length, 2);
  assert.deepEqual((defaultChain[0].video as MediaTrackConstraints).facingMode, {
    ideal: 'environment',
  });
  assert.equal(defaultChain[1].video, true);

  const deviceChain = buildCameraConstraintsList('cam-usb-1');
  assert.equal(deviceChain.length, 3);
  assert.deepEqual((deviceChain[0].video as MediaTrackConstraints).deviceId, {
    exact: 'cam-usb-1',
  });
  assert.equal(deviceChain[2].video, true);
});

test('shouldRetryNextConstraint retries fallback on hardware/constraint mismatches but stops on PermissionDenied', () => {
  assert.equal(shouldRetryNextConstraint({ name: 'OverconstrainedError' }), true);
  assert.equal(shouldRetryNextConstraint({ name: 'NotFoundError' }), true);
  assert.equal(shouldRetryNextConstraint({ name: 'AbortError' }), true);
  assert.equal(shouldRetryNextConstraint({ name: 'NotAllowedError' }), false);
});

test('classifyCameraError provides clear diagnostics for iframe, permission denied, busy camera, and insecure context', () => {
  const insecure = classifyCameraError(new Error('nope'), {
    isSecureContext: false,
    inIframe: false,
    hasMediaDevices: false,
  });
  assert.equal(insecure.code, 'UNSUPPORTED_CONTEXT');

  const iframeBlocked = classifyCameraError(
    { name: 'NotAllowedError', message: 'Permission denied' },
    { isSecureContext: true, inIframe: true, hasMediaDevices: true }
  );
  assert.equal(iframeBlocked.code, 'IFRAME_BLOCKED');
  assert.equal(iframeBlocked.steps.length >= 2, true);

  const browserDenied = classifyCameraError(
    { name: 'NotAllowedError', message: 'Permission denied' },
    { isSecureContext: true, inIframe: false, hasMediaDevices: true, permissionState: 'denied' }
  );
  assert.equal(browserDenied.code, 'PERMISSION_DENIED');
  assert.match(browserDenied.message, /Block/i);

  const inUse = classifyCameraError(
    { name: 'NotReadableError' },
    { isSecureContext: true, inIframe: false, hasMediaDevices: true }
  );
  assert.equal(inUse.code, 'CAMERA_IN_USE');

  const notFound = classifyCameraError(
    { name: 'NotFoundError' },
    { isSecureContext: true, inIframe: false, hasMediaDevices: true }
  );
  assert.equal(notFound.code, 'NO_CAMERA_FOUND');
});
