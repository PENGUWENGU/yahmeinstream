package com.yahstream.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Receives install status events from the Android package installer. */
public class UpdateReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null || !AppUpdater.ACTION_INSTALL_STATUS.equals(intent.getAction())) return;
    AppUpdater.onInstallStatus(intent);
  }
}
