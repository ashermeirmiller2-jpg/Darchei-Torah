package com.shivtitorah.go;

import java.util.*;

/** No mode may expose Settings until every selected package verifies hidden. */
final class PackageBlocker {
  interface Access {
    boolean hidden(String pkg);

    boolean hide(String pkg);

    void record(String pkg);
  }

  static void block(Collection<String> targets, Access access) {
    for (String pkg : targets) {
      if (!access.hidden(pkg)) {
        access.record(pkg);
        if (!access.hide(pkg)) throw new IllegalStateException("Android would not block " + pkg);
      }
      if (!access.hidden(pkg)) throw new IllegalStateException("App remains available: " + pkg);
    }
  }
}
