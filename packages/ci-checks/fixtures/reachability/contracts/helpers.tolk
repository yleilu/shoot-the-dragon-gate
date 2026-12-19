const STEP: int = 0 + 1

fun calledHelper(x: int): int {
    return x + STEP;
}

fun uncalledHelper(x: int): int {
    return x - STEP;
}

fun passedHelper(x: int): int {
    return x * 2;
}

fun applyTo(x: int, f: (int) -> int): int {
    return f(x);
}
